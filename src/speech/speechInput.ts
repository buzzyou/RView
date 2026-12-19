/**
 * 浏览器原生 Web Speech API 封装（兼容 Chrome/Edge/Safari，带自动降级提示）
 */

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionResultListLike {
  length: number;
  [index: number]: SpeechRecognitionResultLike;
}

interface SpeechRecognitionEventLike extends Event {
  resultIndex: number;
  results: SpeechRecognitionResultListLike;
}

interface SpeechRecognitionErrorEventLike extends Event {
  error: string;
  message?: string;
}

interface SpeechRecognitionLike extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

declare global {
  interface Window {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  }
}

export interface SpeechCallbacks {
  onTranscriptUpdate: (finalText: string, interimText: string) => void;
  onStateChange: (isRecording: boolean) => void;
  onError: (friendlyMessage: string, errorCode: string) => void;
}

export function isWebSpeechSupported(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
}

const ERROR_MESSAGES: Record<string, string> = {
  'not-allowed': '麦克风权限被拒绝，请改用下方输入框 + 系统输入法语音听写。',
  'service-not-allowed': '当前浏览器禁止语音识别服务，请直接使用系统输入法语音听写。',
  network: '浏览器语音服务连接失败（国内 Chrome 常见），已自动切换为输入法听写模式。',
  'no-speech': '未检测到语音输入，可继续说话或使用输入法语音听写。',
  'audio-capture': '未检测到可用麦克风设备，请改用输入法语音或手动输入。',
  aborted: '录音已中断。',
};

export class SpeechController {
  private recognition: SpeechRecognitionLike | null = null;
  private isRecording = false;
  private accumulatedFinal = '';

  public start(initialText: string, callbacks: SpeechCallbacks): boolean {
    const Ctor = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Ctor) {
      callbacks.onError('当前浏览器不支持原生网页语音识别，请直接使用输入法语音听写。', 'unsupported');
      return false;
    }

    this.stop();
    this.accumulatedFinal = initialText.trim();

    const recognition = new Ctor();
    recognition.lang = 'zh-CN';
    recognition.continuous = true;
    recognition.interimResults = true;

    recognition.onstart = () => {
      this.isRecording = true;
      callbacks.onStateChange(true);
    };

    recognition.onresult = (event) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        const piece = result[0]?.transcript ?? '';
        if (result.isFinal) {
          this.accumulatedFinal += piece;
        } else {
          interim += piece;
        }
      }
      callbacks.onTranscriptUpdate(this.accumulatedFinal, interim);
    };

    recognition.onerror = (event) => {
      const msg =
        ERROR_MESSAGES[event.error] ??
        `网页语音识别出错（${event.error}），请改用下方输入法语音听写。`;
      if (event.error !== 'no-speech') {
        this.isRecording = false;
        callbacks.onStateChange(false);
      }
      callbacks.onError(msg, event.error);
    };

    recognition.onend = () => {
      this.isRecording = false;
      callbacks.onStateChange(false);
    };

    this.recognition = recognition;
    try {
      recognition.start();
      return true;
    } catch {
      callbacks.onError('无法启动浏览器录音，请改用输入法语音听写。', 'start-failed');
      return false;
    }
  }

  public stop(): void {
    if (this.recognition) {
      try {
        this.recognition.stop();
      } catch {
        // ignore stop errors when already stopped
      }
      this.recognition = null;
    }
    this.isRecording = false;
  }

  public get recording(): boolean {
    return this.isRecording;
  }
}
