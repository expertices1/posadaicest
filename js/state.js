export const state = {
  screen: 'welcome',
  frame: null,
  frameReady: false,
  frameError: false,
  facing: 'user',
  cameraStatus: 'idle',
  cameraCanSwitch: false,
  videoMirrored: false,
  countdown: 0,
  busy: false,
  notice: '',
  result: null,
  format: 'jpeg',
  editor: null,
  revision: 0,
};

export function beginOperation() {
  state.revision += 1;
  return state.revision;
}

export function isCurrent(revision) {
  return state.revision === revision;
}
