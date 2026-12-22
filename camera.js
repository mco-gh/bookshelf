// "Take a photo": the device's camera as a second way to get a shelf photo.
//
// Phones and tablets get their own camera app, which takes better pictures than a page
// can (focus, flash, full resolution). Computers with a camera get a live view in a dialog.
// Either way the result is a File, handed to onPhoto() like one chosen from disk.

const $ = (id) => document.getElementById(id);
const touchScreen = matchMedia('(pointer: coarse)').matches;

async function cameras() {
  try {
    return (await navigator.mediaDevices.enumerateDevices()).filter((device) => device.kind === 'videoinput');
  } catch {
    return [];
  }
}

/**
 * @param {object} options
 * @param {(file: File) => void} options.onPhoto
 * @param {(key: string, vars?: object) => string} options.t
 * @param {() => string} options.locale
 */
export function setupCamera({ onPhoto, t, locale }) {
  const choice = $('camera-choice');
  const dialog = $('camera-dialog');
  const video = $('camera-video');
  const error = $('camera-error');
  const shoot = $('camera-shoot');
  const switchButton = $('camera-switch');

  const named = (blob) => {
    const when = new Intl.DateTimeFormat(locale(), { dateStyle: 'medium', timeStyle: 'short' }).format(new Date());
    return new File([blob], `${t('camera.fileName', { date: when })}.jpg`, { type: blob.type || 'image/jpeg', lastModified: Date.now() });
  };

  // --- Phones and tablets: the camera app ---------------------------------------------
  if (touchScreen) {
    choice.hidden = false;
    $('camera-open').addEventListener('click', () => $('camera-capture').click());
    $('camera-capture').addEventListener('change', (event) => {
      const file = event.target.files[0];
      event.target.value = '';
      if (file) onPhoto(named(file));
    });
    return;
  }

  // --- Computers: a live view ------------------------------------------------------------
  if (!navigator.mediaDevices?.getUserMedia) return;
  const showChoice = async () => {
    choice.hidden = (await cameras()).length === 0;
  };
  showChoice();
  navigator.mediaDevices.addEventListener?.('devicechange', showChoice);

  let stream = null;
  let devices = [];
  let current = 0;
  let attempt = 0; // so a camera that starts after the dialog closed is turned off again

  const stop = () => {
    attempt++;
    stream?.getTracks().forEach((track) => track.stop());
    stream = null;
    video.srcObject = null;
  };

  async function start(deviceId) {
    stop();
    const mine = attempt;
    shoot.disabled = true;
    error.textContent = '';
    video.hidden = true;
    $('camera-status').textContent = t('camera.starting');
    try {
      const wanted = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: 'environment' } }),
          width: { ideal: 3840 },
          height: { ideal: 2160 },
        },
      });
      if (mine !== attempt) {
        wanted.getTracks().forEach((track) => track.stop());
        return;
      }
      stream = wanted;
      video.srcObject = stream;
      await video.play();
      video.hidden = false;
      $('camera-status').textContent = '';
      shoot.disabled = false;
      shoot.focus();
      // Names and ids are only listed once the camera is allowed.
      devices = await cameras();
      const using = stream.getVideoTracks()[0]?.getSettings().deviceId;
      current = Math.max(0, devices.findIndex((device) => device.deviceId === using));
      switchButton.hidden = devices.length < 2;
    } catch (problem) {
      if (mine !== attempt) return;
      console.error(problem);
      $('camera-status').textContent = '';
      const { name } = problem;
      const denied = name === 'NotAllowedError' || name === 'SecurityError';
      const missing = name === 'NotFoundError' || name === 'OverconstrainedError';
      error.textContent = t(denied ? 'camera.denied' : missing ? 'camera.none' : name === 'NotReadableError' ? 'camera.busy' : 'camera.failed');
    }
  }

  $('camera-open').addEventListener('click', () => {
    dialog.showModal();
    start(devices[current]?.deviceId);
  });
  switchButton.addEventListener('click', () => {
    current = (current + 1) % devices.length;
    start(devices[current].deviceId);
  });
  dialog.addEventListener('close', stop);

  shoot.addEventListener('click', () => {
    if (!video.videoWidth) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d').drawImage(video, 0, 0);
    shoot.disabled = true;
    canvas.toBlob(
      (blob) => {
        dialog.close();
        if (blob) onPhoto(named(blob));
      },
      'image/jpeg',
      0.92,
    );
  });
}
