import { Injectable, Logger } from '@nestjs/common';
import { spawn } from 'child_process';

@Injectable()
export class PythonPipeline {
  private readonly logger = new Logger('PythonPipeline');

  /**
   * Python 스크립트를 실행하고 결과를 받아옵니다.
   * @param scriptPath Python 스크립트 경로
   * @param args 실행 인자
   * @param input 입력 데이터 (JSON 직렬화 가능한 객체)
   * @returns Python 스크립트 실행 결과
   */
  async executePython<T>(
    scriptPath: string,
    args: string[] = [],
    input?: any,
  ): Promise<T> {
    this.logger.log(`Executing Python: ${scriptPath}`);
    
    return new Promise((resolve, reject) => {
      const pythonProcess = spawn('python3', [scriptPath, ...args]);
      let output = '';
      let errorOutput = '';

      // 표준 출력 데이터 수집
      pythonProcess.stdout.on('data', (data) => {
        output += data.toString();
      });

      // 표준 에러 수집
      pythonProcess.stderr.on('data', (data) => {
        errorOutput += data.toString();
        this.logger.error(`Python Error: ${data.toString()}`);
      });

      // 입력 데이터가 있으면 전송
      if (input) {
        pythonProcess.stdin.write(JSON.stringify(input));
        pythonProcess.stdin.end();
      }

      // 프로세스 종료 처리
      pythonProcess.on('close', (code) => {
        if (code !== 0) {
          this.logger.error(`Python process exited with code ${code}`);
          return reject(new Error(`Python Error: ${errorOutput}`));
        }

        try {
          // JSON 결과 파싱
          const result = JSON.parse(output);
          resolve(result as T);
        } catch (error) {
          this.logger.error('Failed to parse Python output as JSON');
          reject(new Error(`Invalid output format: ${output}`));
        }
      });

      // 오류 처리
      pythonProcess.on('error', (error) => {
        this.logger.error(`Python process error: ${error.message}`);
        reject(error);
      });
    });
  }
} 