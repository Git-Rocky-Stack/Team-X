import { app } from 'electron';

/** Starts the app again once this process has ended. */
export function relaunchAfterExit(): void {
  // An AppImage has to be started from its own file, not its mount.
  app.relaunch(process.env.APPIMAGE ? { execPath: process.env.APPIMAGE } : undefined);
}
