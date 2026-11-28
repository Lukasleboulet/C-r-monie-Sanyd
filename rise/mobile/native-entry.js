// Point d'entrée des plugins natifs, empaqueté dans public/native.js (npm run build:native).
import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { LocalNotifications } from '@capacitor/local-notifications';
import { Purchases } from '@revenuecat/purchases-capacitor';

window.EclatNative = Capacitor.isNativePlatform()
  ? { platform: Capacitor.getPlatform(), App, Browser, LocalNotifications, Purchases }
  : null;
