import { Injectable } from '@nestjs/common';
import { spawn } from 'child_process';

const DEFAULT_TIMEOUT_MS = 60_000;

@Injectable()
export class PythonPipeline {
  async executePython<T>(
    scriptPath: string,
    args: string[] = [],
    input?: Record<string, unknown>,
    timeoutMs: number = DEFAULT_TIMEOUT_MS,
  ): Promise<T> {
    return new Promise((resolve, reject) => {
      const pythonProcess = spawn('python3', [scriptPath, ...args]);
      let output = '';
      let errorOutput = '';
      let settled = false;

      // 서브프로세스가 응답 없이 멈추면(hang) 타임아웃 없이는 Promise가 영원히
      // 대기하게 되므로, 정해진 시간 안에 종료하지 않으면 강제 종료하고 reject한다.
      const timeout = setTimeout(() => {
        if (settled) return;
        settled = true;
        pythonProcess.kill('SIGKILL');
        reject(new Error(`Python 스크립트 실행이 ${timeoutMs}ms 안에 끝나지 않아 강제 종료했습니다: ${scriptPath}`));
      }, timeoutMs);

      pythonProcess.stdout.on('data', (data) => {
        output += data.toString();
      });

      pythonProcess.stderr.on('data', (data) => {
        errorOutput += data.toString();
      });

      if (input) {
        pythonProcess.stdin.write(JSON.stringify(input));
        pythonProcess.stdin.end();
      }

      pythonProcess.on('close', (code) => {
        if (settled) return;
        clearTimeout(timeout);

        if (code !== 0) {
          settled = true;
          return reject(new Error(`Python Error: ${errorOutput}`));
        }

        // close 이벤트 콜백 내부에서 던지는 예외는 Promise executor의 동기 코드가
        // 아니라서 executor 자체의 try/catch로 잡히지 않는다 — JSON.parse 실패가
        // 그대로 새면 unhandled exception이 될 수 있으므로 명시적으로 감싼다.
        try {
          const result = JSON.parse(output) as T;
          settled = true;
          resolve(result);
        } catch (parseError) {
          settled = true;
          reject(new Error(`Python 출력 결과가 유효한 JSON이 아닙니다: ${parseError instanceof Error ? parseError.message : String(parseError)}`));
        }
      });

      pythonProcess.on('error', (error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        reject(error);
      });
    });
  }
}