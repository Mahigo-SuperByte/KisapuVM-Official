import fs from 'fs';
import path from 'path';
import { EventEmitter } from 'events';
import { chromium, type Browser, type CDPSession, type Page } from 'playwright';
import {
  BROWSER_NETWORK_PROFILES,
  DEFAULT_BROWSER_CONFIG,
  buildChromiumLaunchArgs,
  normalizeBrowserUrl,
  type BrowserEngineConfig,
} from '../src/vm/browserConfig';
import {
  buildDownloadDiskPath,
  formatDownloadedBytesForMDisk,
  sanitizeBrowserPermissions,
  sanitizeDownloadFilename,
  toCdpGrantedPermissions,
  toCdpPermissionEntries,
  validateImportFileList,
  type BrowserDownloadRecord,
  type BrowserFileChooserRequest,
  type BrowserPermissionKey,
  type BrowserPermissionsMap,
} from '../src/vm/browserCapabilities';

export type CefEngineMode = 'cef-native' | 'cef-embedded';

export interface BrowserStateSnapshot {
  connected: boolean;
  launching: boolean;
  engine: CefEngineMode;
  executablePath: string | null;
  url: string;
  title: string;
  isLoading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  scrollY: number;
  scrollHeight: number;
  viewportWidth: number;
  viewportHeight: number;
  config: BrowserEngineConfig;
  error: string | null;
}

export interface BrowserAudioEvent {
  kind: 'pcm' | 'tone' | 'tts';
  pcmBase64?: string;
  sampleRate?: number;
  freq?: number;
  durationMs?: number;
  wave?: 'sine' | 'square' | 'triangle' | 'sawtooth';
  text?: string;
  lang?: string;
  rate?: number;
  pitch?: number;
}

export interface BrowserPermissionPromptEvent {
  permission: BrowserPermissionKey;
  url: string;
  origin: string;
}

function buildVirtualHardwareScript(initialPerms: BrowserPermissionsMap): string {
  const serializedPerms = JSON.stringify(initialPerms);
  return `(function(initialPerms) {
  var w = window;
  w.__mosambiPermissions = Object.assign({}, initialPerms || {});
  w.__mosambiApplyPermissions = function(next) {
    w.__mosambiPermissions = Object.assign({}, w.__mosambiPermissions || {}, next || {});
  };

  function getPermSetting(key) {
    return (w.__mosambiPermissions && w.__mosambiPermissions[key]) || 'ask';
  }

  // 1. navigator.permissions.query override
  try {
    if (navigator.permissions && typeof navigator.permissions.query === 'function') {
      var origQuery = navigator.permissions.query.bind(navigator.permissions);
      var permMap = {
        microphone: 'microphone',
        camera: 'camera',
        geolocation: 'geolocation',
        notifications: 'notifications',
        'clipboard-read': 'clipboard',
        'clipboard-write': 'clipboard',
        midi: 'midi'
      };
      navigator.permissions.query = function(desc) {
        var name = String((desc && desc.name) || '');
        var permKey = permMap[name];
        if (!permKey) return origQuery(desc);
        var setting = getPermSetting(permKey);
        var mappedState = setting === 'allow' ? 'granted' : setting === 'block' ? 'denied' : 'prompt';
