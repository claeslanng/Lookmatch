/** Camera access with the iOS Safari quirks handled (playsinline, muted, gesture to start). */

export type Facing = 'environment' | 'user';
export type CameraStatus = 'idle' | 'starting' | 'live' | 'error';

export interface CameraState {
  status: CameraStatus;
  error?: string;
  facing: Facing;
  /** Tap-to-focus works on this camera (pointsOfInterest; Chrome on Android, some desktops). */
  canFocus: boolean;
  /** More than one camera to switch between. */
  canSwitch: boolean;
}

const REMEMBER = 'lookmatch.camera-ok';
export const cameraWasAllowed = () => localStorage.getItem(REMEMBER) === '1';

export class Camera {
  readonly video: HTMLVideoElement;
  stream: MediaStream | null = null;
  state: CameraState = { status: 'idle', facing: 'environment', canFocus: false, canSwitch: false };
  onChange?: (s: CameraState) => void;
  private seq = 0;

  constructor() {
    const v = document.createElement('video');
    // iOS: without these the video opens fullscreen in the native player, or won't autoplay.
    v.setAttribute('playsinline', '');
    v.setAttribute('webkit-playsinline', '');
    v.muted = true;
    v.autoplay = true;
    // Kept in the document (invisible): Safari may stop updating frames of a detached video.
    Object.assign(v.style, { position: 'fixed', left: '0', top: '0', width: '2px', height: '2px', opacity: '0', pointerEvents: 'none' });
    v.setAttribute('aria-hidden', 'true');
    v.dataset.testid = 'camera-video';
    document.body.appendChild(v);
    this.video = v;
  }

  get track(): MediaStreamTrack | null {
    return this.stream?.getVideoTracks()[0] ?? null;
  }

  private update(p: Partial<CameraState>) {
    this.state = { ...this.state, ...p };
    this.onChange?.(this.state);
  }

  async start(facing: Facing = this.state.facing) {
    const seq = ++this.seq;
    this.stopTracks();
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      this.update({ status: 'error', error: window.isSecureContext
        ? 'This browser has no camera access.'
        : 'The camera needs a secure (https://) connection. Open the app over HTTPS, or on localhost.' });
      return;
    }
    this.update({ status: 'starting', facing, error: undefined });
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: facing },
          // 4:3 like the phone's own camera; the browser picks the nearest mode it has.
          width: { ideal: 1920 },
          height: { ideal: 1440 },
          frameRate: { ideal: 30 },
        },
      });
      if (seq !== this.seq) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      this.stream = stream;
      this.video.srcObject = stream;
      await this.video.play().catch(() => undefined);
      await waitForSize(this.video);
      localStorage.setItem(REMEMBER, '1');
      const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
      const supported = navigator.mediaDevices.getSupportedConstraints() as Record<string, boolean>;
      const caps = (this.track?.getCapabilities?.() ?? {}) as { focusMode?: string[] };
      this.update({
        status: 'live',
        canSwitch: devices.filter((d) => d.kind === 'videoinput').length > 1,
        canFocus: !!supported.pointsOfInterest && !!caps.focusMode?.some((m) => m === 'single-shot' || m === 'continuous'),
      });
    } catch (e) {
      if (seq !== this.seq) return;
      const name = (e as DOMException)?.name;
      const error =
        name === 'NotAllowedError' ? 'Camera access is blocked. Allow it for this site (on iPhone: Settings › Apps › Safari › Camera), then try again.'
        : name === 'NotFoundError' || name === 'OverconstrainedError' ? 'No camera was found.'
        : name === 'NotReadableError' ? 'The camera is in use by another app.'
        : `The camera couldn't start (${name ?? String(e)}).`;
      this.update({ status: 'error', error });
    }
  }

  switchFacing() {
    return this.start(this.state.facing === 'environment' ? 'user' : 'environment');
  }

  /** Focus (and meter) on a point, 0..1 in the video frame. Returns false if unsupported. */
  async focusAt(x: number, y: number): Promise<boolean> {
    const t = this.track;
    if (!t || !this.state.canFocus) return false;
    try {
      await t.applyConstraints({ advanced: [{ pointsOfInterest: [{ x, y }], focusMode: 'single-shot' } as MediaTrackConstraintSet] });
      return true;
    } catch {
      return false;
    }
  }

  private stopTracks() {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video.srcObject = null;
  }

  stop() {
    this.seq++;
    this.stopTracks();
    this.update({ status: 'idle' });
  }

  /** Stop and remove the video element. */
  dispose() {
    this.stop();
    this.video.remove();
  }
}

function waitForSize(v: HTMLVideoElement): Promise<void> {
  if (v.videoWidth > 0) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      v.removeEventListener('loadedmetadata', done);
      v.removeEventListener('resize', done);
      resolve();
    };
    v.addEventListener('loadedmetadata', done);
    v.addEventListener('resize', done);
    setTimeout(done, 3000);
  });
}
