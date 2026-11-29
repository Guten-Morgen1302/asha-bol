import { loadFont as loadDisplay } from "@remotion/google-fonts/BricolageGrotesque";
import { loadFont as loadMono } from "@remotion/google-fonts/JetBrainsMono";

export const display = loadDisplay("normal", { weights: ["400", "600", "800"], subsets: ["latin"] }).fontFamily;
export const mono = loadMono("normal", { weights: ["400", "700"], subsets: ["latin"] }).fontFamily;
export const emoji = '"Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji"';

export const C = {
  bg: "#09100d",
  bg2: "#10201a",
  panel: "#14231d",
  line: "#25382f",
  text: "#f2f7f4",
  muted: "#93a89e",
  accent: "#34d399", // the one brand accent: health green
  amber: "#ffb703",
  green: "#34d399",
  red: "#ff5c61",
};

export const FPS = 30;
export const s = (seconds: number) => Math.round(seconds * FPS);
