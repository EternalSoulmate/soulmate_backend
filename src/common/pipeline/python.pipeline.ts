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
        // 자식 프로세스가 stdin을 읽기 전에 이미 죽어있으면 write()가 EPIPE를
        // 낸다. Node의 EventEmitter는 'error' 리스너가 하나도 없는 상태에서
        // error 이벤트가 발생하면 그 자체를 throw하는데, 앱 전역에
        // uncaughtException 핸들러가 없어서 이 write 하나 때문에 서버 프로세스
        // 전체가 죽을 수 있었다.
        pythonProcess.stdin.on('error', (error) => {
          if (settled) return;
          settled = true;
          clearTimeout(timeout);
          pythonProcess.kill('SIGKILL');
          reject(error);
        });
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