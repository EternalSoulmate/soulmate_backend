import ipaddress
import socket
import requests
import os
import json
import boto3
from urllib.parse import urlparse
from typing import Dict, Union

s3_client = boto3.client("s3")


def _assert_safe_url(url: str) -> None:
    """SSRF 방지: http(s) 스킴만 허용하고, 호스트가 사설/루프백/링크로컬/예약
    IP 대역(예: AWS 메타데이터 엔드포인트 169.254.169.254, 내부 VPC 대역 등)으로
    풀리는 경우 차단한다. 이 함수는 API Gateway를 통해 videoUrl을 외부에서
    받는 경로(호출자가 s3:// 프리픽스를 안 쓰는 경우)에서만 쓰인다."""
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


# ----------------------------------------------------------------------
# 기존 함수: URL을 통한 다운로드
# ----------------------------------------------------------------------
def download_file_from_url(url: str, local_path: str) -> str:
    """퍼블릭 URL(http/https)에서 파일을 다운로드합니다."""
    _assert_safe_url(url)
    os.makedirs(os.path.dirname(local_path), exist_ok=True)
    print(f"Downloading file from URL: {url}")
    # 리다이렉트를 따라가면 최초 검증을 우회해 내부 주소로 재전송될 수 있으므로
    # 리다이렉트는 허용하지 않는다.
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
    """S3 버킷에서 파일을 다운로드합니다."""
    # 디렉토리가 없으면 생성 (Lambda /tmp에 필요)
    os.makedirs(os.path.dirname(local_path), exist_ok=True) 
    print(f"Downloading s3://{bucket_name}/{key} to {local_path}")
    
    # boto3 S3 클라이언트의 download_file 메서드 사용
    s3_client.download_file(bucket_name, key, local_path) 
    print("Download successful.")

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