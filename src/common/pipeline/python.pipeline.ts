import { Injectable } from '@nestjs/common';
import { spawn } from 'child_process';

@Injectable()
export class PythonPipeline {
  async executePython<T>(
    scriptPath: string,
    args: string[] = [],
    input?: Record<string, unknown>,
  ): Promise<T> {
    return new Promise((resolve, reject) => {
      const pythonProcess = spawn('python3', [scriptPath, ...args]);
      let output = '';
      let errorOutput = '';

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
        if (code !== 0) {
          return reject(new Error(`Python Error: ${errorOutput}`));
        }

        const result = JSON.parse(output);
        resolve(result as T);
      });

      pythonProcess.on('error', (error) => {
        reject(error);
      });
    });
  }
} 