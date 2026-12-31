import { createMatchObserver } from '@cod2-studio/analytics';
import { runDemoScanWorker } from '@cod2-web/cgame';
import { createTrackObserver } from './playerTrack';

runDemoScanWorker({ observers: () => [createMatchObserver(), createTrackObserver()] });
