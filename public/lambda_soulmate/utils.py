# utils.py
import json
from typing import Dict, Optional, Union

def parse_event(event: Dict[str, Union[str, Dict[str, str]]]) -> str:
    """
    API Gateway / Lambda 직접 호출 이벤트를 파싱하여 videoUrl을 반환합니다.
    """
    if "body" in event:
        body = event["body"]
        if isinstance(body, str):
            try:
                data = json.loads(body)
            except json.JSONDecodeError:
                # {"videoUrl": "s3://..."} 형태가 아닌 단일 문자열로 온 경우
                data = {"videoUrl": body.strip('"')}
        else:
            data = body
    else:
        data = event # Lambda 직접 호출
    
    video_s3_url = data.get("videoUrl")
    if not video_s3_url or not isinstance(video_s3_url, str):
        raise ValueError("Invalid or missing 'videoUrl' in request body.")
    
    return video_s3_url

def format_response(status_code: int, body_dict: Dict[str, Union[str, int, float]]) -> Dict[str, Union[int, str]]:
    """
    API Gateway에 맞는 표준 응답을 생성합니다.
    """
    return {
        "statusCode": status_code,
        "body": json.dumps(body_dict)
    }