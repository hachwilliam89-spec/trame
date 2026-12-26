import './worker-validation';
import { readScenarioFile } from './read-scenario-file';

addEventListener('message', async ({ data: file }: MessageEvent<File>) => {
  postMessage(await readScenarioFile(await file.arrayBuffer()));
});
