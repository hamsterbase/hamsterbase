export interface CaptureOptions {
  url: string;
  colors: Record<string, string>;
  labels: Record<string, string>;
}

export class CaptureSession {
  options: CaptureOptions;
  directory: string;
  finish: (result: string) => void;
  saving: boolean = false;

  constructor(options: CaptureOptions, directory: string, finish: (result: string) => void) {
    this.options = options;
    this.directory = directory;
    this.finish = finish;
  }

  cancel(): void { if (!this.saving) this.finish('{}'); }
}
