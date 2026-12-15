import type { Href } from 'expo-router';

/** Entry route for the puck setup flow. */
export const SETUP_HREF = '/setup';

/** "Set up the puck again": checks whether the puck is already online before asking for Bluetooth or Wi-Fi. */
export const SETUP_AGAIN_HREF = '/setup/again' as Href;
