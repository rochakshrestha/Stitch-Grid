import { describe, expect, test } from 'bun:test';
import { detectInstallPlatform, installInstructionsFor, type InstallPlatform } from './pwa.ts';

const UA = {
  macSafari:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15',
  macChrome:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Safari/537.36',
  macFirefox: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:137.0) Gecko/20100101 Firefox/137.0',
  windowsChrome:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Safari/537.36',
  windowsEdge:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Safari/537.36 Edg/135.0.0.0',
  iphoneSafari:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.4 Mobile/15E148 Safari/604.1',
  iosChrome:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/135.0.7049.83 Mobile/15E148 Safari/604.1',
};

describe('detectInstallPlatform', () => {
  test('detects Safari on macOS separately from other Mac browsers', () => {
    expect(detectInstallPlatform(UA.macSafari, 0, 'MacIntel')).toBe('mac-safari');
    expect(detectInstallPlatform(UA.macChrome, 0, 'MacIntel')).toBe('chrome');
    expect(detectInstallPlatform(UA.macFirefox, 0, 'MacIntel')).toBe('other');
  });

  test('detects Chromium browsers on Windows', () => {
    expect(detectInstallPlatform(UA.windowsChrome, 0, 'Win32')).toBe('chrome');
    expect(detectInstallPlatform(UA.windowsEdge, 0, 'Win32')).toBe('edge');
  });

  test('detects iPhone, iPad desktop-mode and iOS browsers as iOS', () => {
    expect(detectInstallPlatform(UA.iphoneSafari, 5, 'iPhone')).toBe('ios');
    expect(detectInstallPlatform(UA.iosChrome, 5, 'iPhone')).toBe('ios');
    expect(detectInstallPlatform(UA.macSafari, 5, 'MacIntel')).toBe('ios');
  });
});

describe('installInstructionsFor', () => {
  const platforms: InstallPlatform[] = ['mac-safari', 'ios', 'chrome', 'edge', 'other'];

  test('gives every platform a title, intro and actionable steps', () => {
    for (const platform of platforms) {
      const instructions = installInstructionsFor(platform);
      expect(instructions.title.length).toBeGreaterThan(0);
      expect(instructions.intro.length).toBeGreaterThan(0);
      expect(instructions.steps.length).toBeGreaterThan(0);
      expect(instructions.steps.every((step) => step.trim().length > 0)).toBe(true);
    }
  });

  test('uses platform-specific install paths', () => {
    const safari = installInstructionsFor('mac-safari');
    expect(safari.title).toContain('Dock');
    expect(safari.steps.join(' ')).toContain('File');
    expect(safari.steps.join(' ')).toContain('Add to Dock');
    expect(safari.note).toContain('Sonoma');

    const apple = installInstructionsFor('ios');
    expect(apple.steps.join(' ')).toContain('Safari');
    expect(apple.steps.join(' ')).toContain('Share');
    expect(apple.steps.join(' ')).toContain('Add to Home Screen');

    const chrome = installInstructionsFor('chrome');
    expect(chrome.steps.join(' ')).toContain('Chrome');
    expect(chrome.steps.join(' ')).toContain('Install page as app');

    const edge = installInstructionsFor('edge');
    expect(edge.steps.join(' ')).toContain('Apps');
    expect(edge.steps.join(' ')).toContain('Install this site as an app');

    const other = installInstructionsFor('other');
    expect(other.steps.join(' ')).toContain('Chrome');
    expect(other.note).toContain('Firefox');
  });
});
