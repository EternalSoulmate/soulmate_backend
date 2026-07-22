import contextlib
import ipaddress
import socket
import requests
import os
import json
import boto3
from urllib.parse import urlparse
from urllib3.util import connection as urllib3_connection
from typing import Dict, Union
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

s3_client = boto3.client("s3")


def _get_encryption_key() -> bytes:
    """backend의 CryptoService.encryptBuffer()와 동일한 방식(UTF-8 바이트를 32바이트로
    자르는 방식)으로 키를 파생한다 — 두 쪽이 서로 다른 키 파생 방식을 쓰면 authTag 검증이
    항상 실패한다."""
    encryption_key = os.environ.get("ENCRYPTION_KEY")
    if not encryption_key or len(encryption_key) < 32:
        raise RuntimeError(
            "ENCRYPTION_KEY environment variable is required and must be at least 32 characters"
        )
    return encryption_key.encode("utf-8")[:32]


def _decrypt_aes_256_gcm(ciphertext: bytes, iv_hex: str, auth_tag_hex: str) -> bytes:
    key = _get_encryption_key()
    nonce = bytes.fromhex(iv_hex)
    auth_tag = bytes.fromhex(auth_tag_hex)
    # Node의 crypto 모듈은 암호문과 authTag를 분리해서 다루지만, AESGCM(RFC 5116 스타일
    # AEAD 인터페이스)은 암호문 뒤에 태그가 붙어있는 하나의 블롭을 기대한다.
    return AESGCM(key).decrypt(nonce, ciphertext + auth_tag, None)


def _assert_safe_url(url: str) -> str:
    """SSRF 방지: http(s) 스킴만 허용하고, 호스트가 사설/루프백/링크로컬/예약
    IP 대역(예: AWS 메타데이터 엔드포인트 169.254.169.254, 내부 VPC 대역 등)으로
    풀리는 경우 차단한다. 이 함수는 API Gateway를 통해 videoUrl을 외부에서
    받는 경로(호출자가 s3:// 프리픽스를 안 쓰는 경우)에서만 쓰인다.

    검증에 사용한 IP 중 하나를 반환한다 — 호출자가 실제 요청을 이 IP로
    고정(pin)해서, 여기서 확인한 IP와 실제로 연결하는 IP가 달라지는 DNS
    리바인딩(호스트명을 다시 조회했을 때 공격자가 다른 IP로 응답)을 막는다."""
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https"):
        raise ValueError(f"허용되지 않는 URL 스킴입니다: {parsed.scheme}")
    if not parsed.hostname:
        raise ValueError("URL에 호스트명이 없습니다.")

    try:
        resolved_ips = {info[4][0] for info in socket.getaddrinfo(parsed.hostname, None)}
    except socket.gaierror as exc:
        raise ValueError(f"호스트명을 확인할 수 없습니다: {parsed.hostname}") from exc

    for ip_str in resolved_ips:
        ip = ipaddress.ip_address(ip_str)
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved or ip.is_multicast:
            raise ValueError(f"내부/사설 네트워크 주소로의 요청은 허용되지 않습니다: {ip_str}")

    return next(iter(resolved_ips))


@contextlib.contextmanager
def _pin_dns(hostname: str, ip: str):
    """이 컨텍스트 블록 안에서 나가는 TCP 연결 중 hostname으로 향하는 것만
    검증된 ip로 고정한다. urllib3의 저수준 create_connection만 가로채므로
    TLS SNI/Host 헤더/인증서 검증은 여전히 원래 hostname 기준으로 정상
    동작한다 — _assert_safe_url이 검사한 IP와 실제 요청이 붙는 IP가 달라질
    수 없게 만드는 게 목적이다. (참고: 모듈 레벨 함수를 일시적으로 치환하는
    방식이라 완전히 스레드 세이프하진 않지만, 이 Lambda 핸들러는 요청당
    단일 스레드로 실행되는 전제라 실사용에는 영향이 없다.)"""
    original_create_connection = urllib3_connection.create_connection

    def _patched(address, *args, **kwargs):
        host, port = address
        if host == hostname:
            address = (ip, port)
        return original_create_connection(address, *args, **kwargs)

    urllib3_connection.create_connection = _patched
    try:
        yield
    finally:
        urllib3_connection.create_connection = original_create_connection


# ----------------------------------------------------------------------
# 기존 함수: URL을 통한 다운로드
# ----------------------------------------------------------------------
def download_file_from_url(url: str, local_path: str) -> str:
    """퍼블릭 URL(http/https)에서 파일을 다운로드합니다."""
    pinned_ip = _assert_safe_url(url)
    hostname = urlparse(url).hostname
    os.makedirs(os.path.dirname(local_path), exist_ok=True)
    print(f"Downloading file from URL: {url}")
    # 리다이렉트를 따라가면 최초 검증을 우회해 내부 주소로 재전송될 수 있으므로
    # 리다이렉트는 허용하지 않는다. 검증에 쓴 IP로 실제 연결도 고정(pin)해서,
    # _assert_safe_url 호출 이후 requests가 내부적으로 다시 DNS를 조회할 때
    # 공격자가 다른(내부망) IP로 응답하는 DNS 리바인딩을 막는다.
    with _pin_dns(hostname, pinned_ip):
        response = requests.get(url, stream=True, allow_redirects=False, timeout=30)
        if response.status_code != 200:
            raise RuntimeError(f"Download failed: {response.status_code}")
        with open(local_path, "wb") as f:
            for chunk in response.iter_content(chunk_size=8192):
                f.write(chunk)
    print("Download complete.")
    return local_path

# ----------------------------------------------------------------------
# ⭐️ 누락된 함수 1: S3 버킷에서 파일 다운로드 (lambda_function.py에서 필요함)
# ----------------------------------------------------------------------
def download_file_from_s3(bucket_name: str, key: str, local_path: str) -> None:
    """S3 버킷에서 파일을 다운로드합니다.

    backend(VideoS3Service)가 얼굴이 담긴 영상/프레임을 업로드할 때 AES-256-GCM으로
    암호화하면서 iv/authTag를 오브젝트 메타데이터에 함께 저장해둔다. 그 메타데이터가
    있으면 암호화된 것으로 간주해 여기서 복호화하고, 없으면(AI 모델 파일 등 원래부터
    암호화 대상이 아닌 객체) 받은 그대로 저장한다 — 같은 함수가 두 경우 모두를 처리한다.
    """
    # 디렉토리가 없으면 생성 (Lambda /tmp에 필요)
    os.makedirs(os.path.dirname(local_path), exist_ok=True)
    print(f"Downloading s3://{bucket_name}/{key} to {local_path}")

    response = s3_client.get_object(Bucket=bucket_name, Key=key)
    body = response["Body"].read()
    metadata = response.get("Metadata", {})
    iv_hex = metadata.get("iv")
    auth_tag_hex = metadata.get("authtag")

    if iv_hex and auth_tag_hex:
        body = _decrypt_aes_256_gcm(body, iv_hex, auth_tag_hex)
        print("Download + decrypt (AES-256-GCM) successful.")
    else:
        print("Download successful (object was not encrypted).")

    with open(local_path, "wb") as f:
        f.write(body)

# ----------------------------------------------------------------------
# ⭐️ 누락된 함수 2: JSON 결과 S3에 업로드 (lambda_function.py에서 필요함)
# ----------------------------------------------------------------------
def upload_json_to_s3(bucket_name: str, key: str, payload: Dict[str, Union[str, int, float, list]]) -> str:
    """결과 JSON을 S3에 업로드하고 URL을 반환합니다."""
    print(f"Uploading JSON result to s3://{bucket_name}/{key}")
    
    s3_client.put_object(
        Bucket=bucket_name,
        Key=key,
        Body=json.dumps(payload, ensure_ascii=False).encode('utf-8'),
        ContentType='application/json'
    )
    
    result_url = f"s3://{bucket_name}/{key}"
    return result_url