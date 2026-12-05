import {Config} from '@remotion/cli/config';

// Valores para `npx remotion …` a mano. El CLI bin/claqueta-montar.mjs fija los suyos.
Config.setVideoImageFormat('jpeg');
Config.setConcurrency(4);
Config.setOverwriteOutput(true);
