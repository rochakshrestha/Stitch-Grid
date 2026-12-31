export type InstallPlatform = 'mac-safari' | 'ios' | 'chrome' | 'edge' | 'other';

export interface InstallInstructions {
  title: string;
  intro: string;
  steps: string[];
  note?: string;
}

export interface PwaInstallSnapshot {
  /** True when the app is already running as an installed standalone window. */
  standalone: boolean;
  /** True when the browser has given us a deferred install prompt we can open. */
  canPrompt: boolean;
}

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt: () => Promise<void>;
}

type NavigatorWithStandalone = Navigator & { standalone?: boolean };

const SERVER_SNAPSHOT: PwaInstallSnapshot = { standalone: false, canPrompt: false };

let initialized = false;
let installed = false;
let promptEvent: BeforeInstallPromptEvent | null = null;
let snapshot: PwaInstallSnapshot = SERVER_SNAPSHOT;
const listeners = new Set<() => void>();

function refreshSnapshot(): void {
  const next: PwaInstallSnapshot = {
    standalone: installed || isStandaloneDisplay(),
    canPrompt: promptEvent !== null,
  };
  if (next.standalone === snapshot.standalone && next.canPrompt === snapshot.canPrompt) return;
  snapshot = next;
  for (const listener of listeners) listener();
}

function isStandaloneDisplay(): boolean {
  if (typeof window === 'undefined') return false;
  const displayStandalone =
    typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches;
  const iosStandalone = (window.navigator as NavigatorWithStandalone).standalone === true;
  return displayStandalone || iosStandalone;
}

/**
 * Starts listening for install lifecycle events. Call once from the app entry
 * point before rendering so `beforeinstallprompt` isn't missed.
 */
export function initPwaInstall(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  installed = isStandaloneDisplay();
  refreshSnapshot();

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    promptEvent = event as BeforeInstallPromptEvent;
    refreshSnapshot();
  });

  window.addEventListener('appinstalled', () => {
    promptEvent = null;
    installed = true;
    refreshSnapshot();
  });

  if (typeof window.matchMedia === 'function') {
    const media = window.matchMedia('(display-mode: standalone)');
    media.addEventListener?.('change', () => refreshSnapshot());
  }
}

export function subscribePwaInstall(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getPwaInstallSnapshot(): PwaInstallSnapshot {
  return snapshot;
}

export function getPwaInstallServerSnapshot(): PwaInstallSnapshot {
  return SERVER_SNAPSHOT;
}

/** Opens the browser's native install prompt if one is available. */
export async function promptPwaInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  const event = promptEvent;
  if (!event) return 'unavailable';

  // A deferred prompt can only be used once; clear it before awaiting the UI.
  promptEvent = null;
  refreshSnapshot();

  try {
    await event.prompt();
    const choice = await event.userChoice;
    if (choice.outcome === 'accepted') {
      installed = true;
      refreshSnapshot();
    }
    return choice.outcome;
  } catch {
    return 'unavailable';
  }
}

/**
 * Registers the production app-shell service worker. Development keeps using
 * Vite directly so HMR and unminified chunks don't get cached.
 */
export function registerPwaServiceWorker(): void {
  if (typeof window === 'undefined' || !import.meta.env.PROD) return;
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return;

  const register = () => {
    void navigator.serviceWorker
      .register('/sw.js', { scope: '/', updateViaCache: 'none' })
      .catch((error) => console.warn('StitchGrid service worker registration failed:', error));
  };

  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });
}

export function detectInstallPlatform(
  userAgent: string,
  maxTouchPoints = 0,
  platform = '',
): InstallPlatform {
  const isIOSDevice =
    /iPad|iPhone|iPod/i.test(userAgent) || (platform === 'MacIntel' && maxTouchPoints > 1);
  if (isIOSDevice) return 'ios';

  const isMac = /Macintosh|Mac OS X/i.test(userAgent) || platform.startsWith('Mac');
  const isEdge = /Edg\//i.test(userAgent);
  const isChrome = /Chrome\/|Chromium\//i.test(userAgent) && !isEdge;
  const isSafari =
    /Safari\//i.test(userAgent) &&
    !isChrome &&
    !isEdge &&
    !/OPR\/|FxiOS|CriOS|EdgiOS/i.test(userAgent);

  if (isMac && isSafari) return 'mac-safari';
  if (isEdge) return 'edge';
  if (isChrome) return 'chrome';
  return 'other';
}

export function installInstructionsFor(platform: InstallPlatform): InstallInstructions {
  switch (platform) {
    case 'mac-safari':
      return {
        title: 'Add StitchGrid to your Dock',
        intro: 'Safari installs web apps straight to the Dock — no extra download needed.',
        steps: [
          'In Safari’s menu bar, open the File menu.',
          'Choose Add to Dock….',
          'Click Add. StitchGrid opens in its own window with a Dock icon.',
        ],
        note: 'Add to Dock requires macOS Sonoma (Safari 17) or later. On older macOS, install StitchGrid from Chrome or Edge instead.',
      };
    case 'ios':
      return {
        title: 'Add StitchGrid to your Home Screen',
        intro: 'Install StitchGrid as a full-screen app on your iPhone or iPad.',
        steps: [
          'Open this page in Safari (if you are using another browser, switch to Safari first).',
          'Tap the Share button in the toolbar.',
          'Choose Add to Home Screen, then tap Add.',
        ],
        note: 'StitchGrid gets its own Home Screen icon and opens without Safari’s address bar.',
      };
    case 'chrome':
      return {
        title: 'Install StitchGrid on this computer',
        intro: 'Run StitchGrid in its own window with a taskbar or Dock icon, without browser tabs.',
        steps: [
          'Open Chrome’s menu (⋮) in the top-right corner.',
          'Choose Cast, save, and share → Install page as app (the wording varies slightly by version).',
          'Click Install. StitchGrid opens in a standalone window.',
        ],
        note: 'If the install option is missing, StitchGrid may already be installed or this browser may be managed by your organization.',
      };
    case 'edge':
      return {
        title: 'Install StitchGrid on this computer',
        intro: 'Run StitchGrid in its own window with a taskbar or Dock icon, without browser tabs.',
        steps: [
          'Open Edge’s menu (⋯) in the top-right corner.',
          'Choose Apps → Install this site as an app.',
          'Click Install. StitchGrid opens in a standalone window.',
        ],
        note: 'You can pin the installed app to your taskbar or Dock for one-click access.',
      };
    default:
      return {
        title: 'Use StitchGrid as a desktop app',
        intro: 'Your current browser doesn’t offer one-click app installation.',
        steps: [
          'Open StitchGrid in Chrome or Edge on Windows, or Chrome, Edge or Safari on Mac.',
          'Use the install icon in the address bar or the browser’s Install app menu.',
        ],
        note: 'Firefox on desktop does not install progressive web apps, but StitchGrid keeps working in a regular tab.',
      };
  }
}

export function currentInstallPlatform(): InstallPlatform {
  if (typeof navigator === 'undefined') return 'other';
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  return detectInstallPlatform(
    nav.userAgent ?? '',
    nav.maxTouchPoints ?? 0,
    nav.userAgentData?.platform ?? nav.platform ?? '',
  );
}
