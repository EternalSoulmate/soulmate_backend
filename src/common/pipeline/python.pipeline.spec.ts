import { EventEmitter } from 'events';
import * as childProcess from 'child_process';
import { PythonPipeline } from './python.pipeline';

jest.mock('child_process');

function createFakeProcess() {
  const proc = new EventEmitter() as EventEmitter & {
    stdout: EventEmitter;
    stderr: EventEmitter;
    stdin: EventEmitter & { write: jest.Mock; end: jest.Mock };
    kill: jest.Mock;
  };
  proc.stdout = new EventEmitter();
  proc.stderr = new EventEmitter();
  const stdin = new EventEmitter() as EventEmitter & { write: jest.Mock; end: jest.Mock };
  stdin.write = jest.fn();
  stdin.end = jest.fn();
  proc.stdin = stdin;
  proc.kill = jest.fn();
  return proc;
}

describe('PythonPipeline', () => {
  let pipeline: PythonPipeline;
  const mockedSpawn = jest.mocked(childProcess.spawn);

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useRealTimers();
    pipeline = new PythonPipeline();
  });

  it('resolves with the parsed JSON output when the script exits 0', async () => {
    const fakeProcess = createFakeProcess();
    mockedSpawn.mockReturnValue(fakeProcess as never);

    const resultPromise = pipeline.executePython<{ ok: boolean }>('script.py');
    fakeProcess.stdout.emit('data', Buffer.from('{"ok":true}'));
    fakeProcess.emit('close', 0);

    await expect(resultPromise).resolves.toEqual({ ok: true });
  });

  it('writes the input as JSON to stdin before closing it', async () => {
    const fakeProcess = createFakeProcess();
    mockedSpawn.mockReturnValue(fakeProcess as never);

    const resultPromise = pipeline.executePython('script.py', [], { foo: 'bar' });
    fakeProcess.stdout.emit('data', Buffer.from('{}'));
    fakeProcess.emit('close', 0);
    await resultPromise;

    expect(fakeProcess.stdin.write).toHaveBeenCalledWith(JSON.stringify({ foo: 'bar' }));
    expect(fakeProcess.stdin.end).toHaveBeenCalled();
  });

  it('rejects with the captured stderr when the process exits non-zero', async () => {
    const fakeProcess = createFakeProcess();
    mockedSpawn.mockReturnValue(fakeProcess as never);

    const resultPromise = pipeline.executePython('script.py');
    fakeProcess.stderr.emit('data', Buffer.from('boom'));
    fakeProcess.emit('close', 1);

    await expect(resultPromise).rejects.toThrow('Python Error: boom');
  });

  describe('malformed JSON output (close-handler exception regression)', () => {
    it('rejects with a clear error instead of throwing an unhandled exception', async () => {
      const fakeProcess = createFakeProcess();
      mockedSpawn.mockReturnValue(fakeProcess as never);

      const resultPromise = pipeline.executePython('script.py');
      fakeProcess.stdout.emit('data', Buffer.from('not valid json'));
      fakeProcess.emit('close', 0);

      await expect(resultPromise).rejects.toThrow('유효한 JSON이 아닙니다');
    });
  });

  describe('hang / timeout regression', () => {
    it('kills the process and rejects when it does not close within the timeout', async () => {
      jest.useFakeTimers();
      const fakeProcess = createFakeProcess();
      mockedSpawn.mockReturnValue(fakeProcess as never);

      const resultPromise = pipeline.executePython('script.py', [], undefined, 5000);
      const assertion = expect(resultPromise).rejects.toThrow('강제 종료했습니다');
      jest.advanceTimersByTime(5000);

      await assertion;
      expect(fakeProcess.kill).toHaveBeenCalledWith('SIGKILL');
    });

    it('does not reject twice when close fires shortly after the timeout already fired', async () => {
      jest.useFakeTimers();
      const fakeProcess = createFakeProcess();
      mockedSpawn.mockReturnValue(fakeProcess as never);

      const resultPromise = pipeline.executePython('script.py', [], undefined, 1000);
      const assertion = expect(resultPromise).rejects.toThrow('강제 종료했습니다');
      jest.advanceTimersByTime(1000);
      fakeProcess.emit('close', 0); // 타임아웃 이후 뒤늦게 도착한 close는 무시되어야 한다

      await assertion;
    });
  });

  it('rejects when spawn itself errors (e.g. python3 not found)', async () => {
    const fakeProcess = createFakeProcess();
    mockedSpawn.mockReturnValue(fakeProcess as never);

    const resultPromise = pipeline.executePython('script.py');
    fakeProcess.emit('error', new Error('spawn python3 ENOENT'));

    await expect(resultPromise).rejects.toThrow('spawn python3 ENOENT');
  });

  // 회귀 테스트: stdin에 'error' 리스너가 없으면, 자식 프로세스가 stdin을 읽기
  // 전에 죽어있을 때 write()가 내는 EPIPE가 리스너 없는 EventEmitter error
  // 이벤트로 그대로 throw되어 서버 프로세스 전체가 죽을 수 있었다.
  it('rejects (rather than crashing the process) when writing to stdin fails', async () => {
    const fakeProcess = createFakeProcess();
    mockedSpawn.mockReturnValue(fakeProcess as never);

    const resultPromise = pipeline.executePython('script.py', [], { foo: 'bar' });
    fakeProcess.stdin.emit('error', new Error('EPIPE'));

    await expect(resultPromise).rejects.toThrow('EPIPE');
    expect(fakeProcess.kill).toHaveBeenCalledWith('SIGKILL');
  });
});
