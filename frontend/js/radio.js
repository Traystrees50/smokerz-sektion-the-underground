// Local music stays on the device. External stations open on their own sites.
export function initRadio() {
  const player = document.getElementById('radioPlayer');
  const file = document.getElementById('radioFile');
  const volume = document.getElementById('radioVolume');
  const status = document.getElementById('radioStatus');
  let url = null;
  const saved = Number(localStorage.getItem('sz-radio-volume') ?? 0.45);
  player.volume = Number.isFinite(saved) ? Math.max(0, Math.min(1, saved)) : 0.45;
  volume.value = String(player.volume);
  volume.oninput = () => {
    player.volume = Number(volume.value);
  };
  player.addEventListener('volumechange', () => {
    volume.value = String(player.volume);
    localStorage.setItem('sz-radio-volume', volume.value);
  });
  file.onchange = () => {
    const selected = file.files?.[0];
    if (!selected) return;
    player.pause();
    if (url) URL.revokeObjectURL(url);
    url = URL.createObjectURL(selected);
    player.src = url;
    status.textContent = selected.name;
    player.play().catch(() => { status.textContent = selected.name + ' · press play'; });
  };
  player.onerror = () => { if (url) status.textContent = 'This file could not be played. Try MP3, WAV or OGG.'; };
  document.getElementById('radioClear').onclick = () => {
    player.pause();
    player.removeAttribute('src');
    player.load();
    if (url) URL.revokeObjectURL(url);
    url = null;
    file.value = '';
    status.textContent = 'No local track selected';
  };
  addEventListener('pagehide', (event) => { if (!event.persisted && url) URL.revokeObjectURL(url); });
}
