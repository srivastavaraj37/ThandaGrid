import type { Href } from 'expo-router';

/** Entry route for the puck setup flow. */
export const SETUP_HREF = '/setup';

/** "Set up the puck again": checks whether the puck is already online before asking for Bluetooth or Wi-Fi. */
export const SETUP_AGAIN_HREF = '/setup/again' as Href;

/** Add temperatures to a taught remote: keeps the signals the puck already has. */
export const TEACH_MORE_HREF = '/setup/again?teach=keep' as Href;

/** The AC's own fan: three extra signals for a taught remote. */
export const FAN_HREF = '/fan' as Href;

/** The Wi-Fi networks the puck knows: home Wi-Fi and the family's hotspots. */
export const WIFI_HREF = '/wifi' as Href;

/** Links a computer's browser: scans the code the website shows. */
export const LINK_HREF = '/link' as Href;

/** One tap: the puck runs a fast evening on the real AC, marked TEST. */
export const DEMO_HREF = '/demo' as Href;

/** Everything about the puck itself: its state, setup again, the quick demo and what it learned. */
export const PUCK_HREF = '/puck' as Href;
