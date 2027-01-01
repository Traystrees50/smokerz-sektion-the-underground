// Local audio stays on the device. External services open on their own sites.
export function initRadio() {
  const el = id => document.getElementById(id);
  const player = el('radioPlayer'), file = el('radioFile'), volume = el('radioVolume');
  const status = el('radioStatus'), queue = el('radioQueue');
  let tracks = [], index = -1, url = null, shuffle = false, repeat = false;
  const saved = Number(localStorage.getItem('sz-radio-volume') ?? 0.45);
  player.volume = Number.isFinite(saved) ? Math.max(0, Math.min(1, saved)) : 0.45;
  volume.value = String(player.volume);
  volume.oninput = () => { player.volume = Number(volume.value); };
  player.addEventListener('volumechange', () => {
    volume.value = String(player.volume);
    localStorage.setItem('sz-radio-volume', volume.value);
  });
  function render() {
    queue.replaceChildren();
    tracks.forEach((track, i) => {
      const b = document.createElement('button');
      b.className = 'ghost' + (i === index ? ' on' : '');
      b.textContent = track.name; b.onclick = () => playAt(i);
      queue.appendChild(b);
    });
  }
  function playAt(i) {
    if (!tracks.length) return;
    index = (i + tracks.length) % tracks.length;
    player.pause();
    if (url) URL.revokeObjectURL(url);
    url = URL.createObjectURL(tracks[index]); player.src = url;
    status.textContent = tracks[index].name;
    player.play().catch(() => { status.textContent = tracks[index]?.name + ' · press play'; });
    render();
  }
  function next() {
    if (!tracks.length) return;
    let i = index + 1;
    if (shuffle && tracks.length > 1) i = (index + 1 + Math.floor(Math.random() * (tracks.length - 1))) % tracks.length;
    playAt(i);
  }
  file.onchange = () => {
    const selected = [...(file.files || [])];
    if (!selected.length) return;
    tracks.push(...selected); file.value = '';
    if (index < 0) playAt(0); else render();
  };
  el('radioPrev').onclick = () => playAt(index - 1);
  el('radioNext').onclick = next;
  el('radioPlay').onclick = () => {
    if (index < 0) return;
    if (player.paused) player.play().catch(() => { status.textContent = 'Press play to start audio'; });
    else player.pause();
  };
  el('radioShuffle').onclick = () => {
    shuffle = !shuffle; el('radioShuffle').setAttribute('aria-pressed', String(shuffle));
  };
  el('radioRepeat').onclick = () => {
    repeat = !repeat; player.loop = repeat; el('radioRepeat').setAttribute('aria-pressed', String(repeat));
  };
  player.onended = () => { if (index + 1 < tracks.length || shuffle) next(); };
  player.onerror = () => { if (url) status.textContent = 'Could not play this file. Try another audio format.'; };
  el('radioClear').onclick = () => {
    player.pause(); player.removeAttribute('src'); player.load();
    if (url) URL.revokeObjectURL(url);
    url = null; tracks = []; index = -1; file.value = '';
    status.textContent = 'No local track selected'; render();
  };
  addEventListener('pagehide', event => { if (!event.persisted && url) URL.revokeObjectURL(url); });
}
