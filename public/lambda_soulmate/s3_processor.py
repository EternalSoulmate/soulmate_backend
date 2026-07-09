import requests
import os
import json
import boto3
from typing import Dict, Union

s3_client = boto3.client("s3")

# ----------------------------------------------------------------------
# 기존 함수: URL을 통한 다운로드
# ----------------------------------------------------------------------
def download_file_from_url(url: str, local_path: str) -> str:
    """퍼블릭 URL(http/https)에서 파일을 다운로드합니다."""
    os.makedirs(os.path.dirname(local_path), exist_ok=True)
    print(f"Downloading file from URL: {url}")
    response = requests.get(url, stream=True)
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