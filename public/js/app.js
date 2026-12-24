(() => {
  const $ = (s, root = document) => root.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const on = (s, event, fn) => $$(s).forEach((n) => n.addEventListener(event, (e) => fn(n, e)));
  const click = (s, fn) => on(s, 'click', fn);
  const press = (s, test) => $$(s).forEach((n) => n.setAttribute('aria-pressed', test(n)));
  const pick = (list) => list[Math.floor(Math.random() * list.length)];
  const store = { get: (k) => localStorage.getItem(`as-${k}`), set: (k, v) => localStorage.setItem(`as-${k}`, v) };

  function el(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    Object.entries(props).forEach(([k, v]) => {
      if (k === 'text') node.textContent = v;
      else if (k === 'onclick') node.addEventListener('click', v);
      else if (v !== false) node.setAttribute(k, v);
    });
    node.append(...children.filter(Boolean));
    return node;
  }
  const picture = (src, size) => el('img', { class: 'icon', src, alt: '', style: `--s:${size / 10}rem` });
  const faceUrl = (face) => `/img/faces/${face}.svg`;
  const faceImg = (face, size) => picture(faceUrl(face), size);
  const icon = (name, size) => picture(`/img/icons/${name}.svg`, size);
  const socket = io({ autoConnect: false });
  const board = new Board($('#canvas'), (op) => socket.emit('draw', op));
  const camera = new AirCamera({ socket, board, toast });
  const muted = new Set();
  let state = null, prev = null, deadline = null, showLobby = false;
  let seat = JSON.parse(sessionStorage.getItem('as-seat'));
  let toastTimer;
  function toast(text) {
    $('#toast').textContent = text;
    $('#toast').classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => $('#toast').classList.remove('on'), 3200);
  }

  const show = (screen) => $$('.screen').forEach((s) => { s.hidden = s.dataset.for !== screen; });
  const faces = $('#face').dataset.faces.split(' ');
  const invited = document.body.dataset.code;
  let faceIndex, tab;
  let step = 0;

  function setFace(i) {
    faceIndex = (i + faces.length) % faces.length;
    const face = faces[faceIndex];
    $('#face').src = faceUrl(face);
    $('.face-ring').style.setProperty('--ring', `var(--${face})`);
    store.set('face', face);
  }
  function setTab(name) {
    tab = name;
    $$('[data-tab]').forEach((b) => b.setAttribute('aria-selected', b.dataset.tab === tab));
    $('#code').hidden = tab !== 'private';
    $('#play-label').textContent = tab === 'private' ? 'Join room' : 'Play';
  }
  setFace(Math.max(0, faces.indexOf(store.get('face'))));
  setTab(invited ? 'private' : 'quick');
  $('#name').value = store.get('name') || '';
  click('[data-face]', (b) => setFace(faceIndex + Number(b.dataset.face)));
  click('[data-tab]', (b) => setTab(b.dataset.tab));
  click('#randomize', () => {
    setFace(faceIndex + 1 + Math.floor(Math.random() * (faces.length - 1)));
    $('#name').value = pick(['Turbo', 'Wobbly', 'Sneaky', 'Cosmic', 'Sleepy', 'Dizzy', 'Jolly', 'Mighty']) + pick(['Panda', 'Pencil', 'Falcon', 'Noodle', 'Camel', 'Doodle', 'Koala', 'Mango']);
  });
  click('[data-step]', (b) => {
    step = (step + Number(b.dataset.step) + 5) % 5;
    ['.how .step', '.how .dots i'].forEach((s) => $$(s).forEach((n, i) => n.classList.toggle('on', i === step)));
  });

  function enter(mode) {
    const name = $('#name').value.trim();
    const code = $('#code').value.trim();
    if (!name) { toast('Pick a nickname first.'); return; }
    if (mode === 'join' && !code) { toast('Type the room code first.'); return; }
    store.set('name', name);
    $('.messages').replaceChildren();
    muted.clear();
    socket.emit('enter', { mode, name, code, face: faces[faceIndex] }, (res) => {
      if (!res.ok) { toast(res.message); return; }
      setSeat({ code: res.code, token: res.token });
      Sound.play('join');
      if (mode === 'practice') $('#dlg-camera').showModal();
    });
  }
  on('#play-form', 'submit', (form, e) => { e.preventDefault(); enter(tab === 'private' ? 'join' : 'quick'); });
  click('#create', () => enter('create'));
  click('#practice', () => enter('practice'));

  function setSeat(next) {
    seat = next;
    sessionStorage.setItem('as-seat', JSON.stringify(seat));
    history.replaceState(null, '', seat ? `/r/${seat.code}` : '/');
  }

  function goHome(message) {
    camera.stop();
    setSeat(null);
    state = null;
    prev = null;
    board.setEnabled(false);
    $$('dialog[open]').forEach((d) => d.close());
    $('#code').value = '';
    setTab('quick');
    document.title = 'Air Scribble';
    show('home');
    if (message) toast(message);
  }

  socket.on('connect', () => {
    $('#offline').hidden = true;
    if (!seat) return;
    if (!state && invited && invited !== seat.code) { seat = null; return; }
    const { code } = seat;
    socket.emit('resume', seat, (res) => {
      if (res.ok) { camera.announce(); return; }
      goHome(state && 'You were away too long and lost your seat.');
      $('#code').value = code;
      if (invited) setTab('private');
    });
  });
  socket.on('disconnect', () => { $('#offline').hidden = false; board.setEnabled(false); });
  socket.on('connect_error', () => { $('#offline').hidden = false; });
  socket.on('kicked', () => goHome('You were kicked from the room.'));
  socket.on('replaced', () => goHome('You opened this game in another tab.'));
  socket.on('draw', (op) => board.apply(op));
  socket.on('draw:sync', (items) => board.load(items));
  socket.on('chat', addMessage);
  socket.on('state', (next) => {
    if (!seat) return;
    prev = state;
    state = next;
    deadline = next.msLeft == null ? null : Date.now() + next.msLeft;
    render();
    sounds();
  });
  socket.on('artist:camera', (jpeg) => {
    if (state && state.phase === 'drawing' && !drawing() && !muted.has(byId(state.drawerId)?.name)) camera.artist(jpeg);
  });

  const byId = (id) => state.players.find((p) => p.id === id);
  const me = () => byId(state.you);
  const isHost = () => state.hostId === state.you && !state.isPublic;
  const drawing = () => state.drawerId === state.you;
  const nameOf = (p) => (p.id === state.you ? `${p.name} (You)` : p.name);

  function render() {
    if (state.phase !== 'gameover') showLobby = false;
    if (state.phase === 'lobby' || showLobby) { show('lobby'); renderLobby(); }
    else if (state.phase === 'gameover') { show('podium'); renderPodium(); }
    else { show('game'); renderGame(); }
    $$('[data-code-text]').forEach((n) => { n.textContent = state.code; });
    board.setEnabled(state.phase === 'drawing' && drawing());
    camera.showLive();
    camera.share = state.settings.showCamera && state.cameraOk && board.enabled;
    $$('.practice-only').forEach((n) => { n.hidden = !state.practice || state.phase !== 'drawing'; });
    $$('.group-only').forEach((n) => { n.hidden = state.practice; });
    document.title = state.choices ? '✏️ Your turn! · Air Scribble' : state.practice ? 'Practice · Air Scribble' : `${state.code} · Air Scribble`;
    if (prev && (prev.drawerId !== state.drawerId || prev.phase !== state.phase)) camera.noArtist();
    renderBoxes();
    const ask = state.settings.showCamera && !state.cameraOk;
    $('#cam-shared').hidden = !state.settings.showCamera;
    if (ask && !$('#dlg-notice').open) $('#dlg-notice').showModal();
    if (!ask) $('#dlg-notice').close();
    tick();
  }

  const smallScreen = window.matchMedia('(max-width: 900px), (max-aspect-ratio: 1/1)');

  function myCamera() {
    return {
      on: ['Starting your camera…', 'Waiting for the first picture.'],
      starting: ['Starting your camera…', 'This takes a few seconds.'],
      failed: ['Your camera is off', camera.why, 'Try again'],
      off: ['Your camera is off', "It isn't turned on. Turn it on to draw in the air!", 'Turn on camera'],
    }[camera.status];
  }

  function cameraStatus({ phase, isPublic, settings: { showCamera } }) {
    if (drawing() && phase !== 'reveal') return myCamera();
    const artist = byId(state.drawerId);
    if (!artist || phase === 'reveal') return ['No one is drawing', 'The next turn starts soon.'];
    const { name } = artist;
    if (phase === 'choosing') return ['No one is drawing yet', `${name} is choosing a word.`];
    if (!showCamera) return [`${name}'s camera is hidden`, isPublic ? 'Cameras are private in public games.' : 'The host chose to keep cameras private.'];
    if (muted.has(name)) return [`${name}'s camera is hidden`, `You muted ${name}.`];
    if (!artist.connected) return [`${name}'s camera is off`, `${name} lost connection.`];
    if (!artist.cameraOn) return [`${name}'s camera is off`, `${name} is drawing without it.`];
    if (!artist.cameraOk) return [`${name}'s camera is hidden`, `${name} hasn't agreed to show it.`];
    return [`${name}'s camera is on`, 'Waiting for the picture…'];
  }

  function renderBox(id, [title, why, button], live) {
    const box = $(`#${id}-box`);
    const isLive = camera.isLive(id);
    box.classList.toggle('live', isLive);
    $('.webcam-why b', box).textContent = title;
    $('.webcam-why span', box).textContent = why;
    $('button', box).textContent = button;
    $('button', box).hidden = isLive || !button;
    $('figcaption', box).textContent = isLive ? `Live · ${live}` : 'Camera';
  }

  function renderBoxes() {
    if (!state) return;
    const [title, why, button] = cameraStatus(state);
    const setUp = !drawing() && ['off', 'failed'].includes(camera.status) && 'Set up my camera';
    const viewers = state.settings.showCamera ? 'everyone sees this' : 'only you see this';
    renderBox('webcam', [title, why, button || setUp], drawing() ? viewers : byId(state.drawerId)?.name);
    renderBox('lobby-webcam', myCamera(), 'only you see this');
  }
  camera.onChange = renderBoxes;
  smallScreen.addEventListener('change', renderBoxes);

  function renderLobby() {
    const { settings, players, maxPlayers, isPublic } = state;
    $('#lobby-count').textContent = `${players.length} / ${maxPlayers}`;
    const tiles = players.map((p) => {
      const host = p.id === state.hostId && !isPublic;
      return el('button', { class: 'card tile', disabled: p.id === state.you, onclick: () => playerDialog(p) },
        el('span', { class: 'crown' }, host && icon('crown', 26)),
        faceImg(p.face, 84),
        el('span', { class: 'strong name', text: nameOf(p) }),
        el('span', { class: `pill ${p.connected ? 'ok' : 'warn'}`, text: !p.connected ? 'Reconnecting…' : host ? 'Host' : 'Ready' }));
    });
    if (tiles.length < maxPlayers) tiles.push(el('button', { class: 'slot', onclick: copyInvite }, el('b', { text: '+' }), el('span', { text: 'Invite' })));
    $('#tiles').classList.toggle('many', tiles.length > 8);
    $('#tiles').replaceChildren(...tiles);
    $$('[data-setting]').forEach((f) => { f.value = settings[f.dataset.setting]; });
    $$('[name=difficulty]').forEach((r) => { r.checked = r.value === settings.difficulty; });
    $('#showCamera').checked = settings.showCamera;
    $$('.lobby-settings select, .lobby-settings input').forEach((f) => { f.disabled = !isHost() || state.phase !== 'lobby'; });
    $('#camera-note').textContent = settings.showCamera ? 'On: everyone sees whoever draws with a camera' : 'Off: cameras stay private';
    $('#invite').value = inviteUrl();
    const enough = players.filter((p) => p.connected).length > 1;
    $('#start').disabled = !isHost() || !enough;
    $('#start span').textContent = isHost() && enough ? 'Start game!' : isHost() || isPublic ? 'Waiting for players' : 'Waiting for host';
  }

  function renderPlayers() {
    const list = [...state.players].sort((a, b) => a.rank - b.rank);
    $('#players').classList.toggle('many', list.length > 11);
    $('#players').replaceChildren(...list.map((p) => el('li', {}, el('button', {
      class: `player${p.guessed ? ' guessed' : ''}${p.id === state.you ? ' you' : ''}${p.connected ? '' : ' away'}`,
      disabled: p.id === state.you,
      onclick: () => playerDialog(p),
    },
    el('b', { class: 'rank', text: `#${p.rank}` }),
    el('span', { class: 'info' },
      el('span', { class: 'strong', text: nameOf(p) }),
      el('span', { class: 'body-s', text: p.connected ? (state.practice ? 'Practicing' : `${p.score} points`) : 'Reconnecting…' })),
    p.guessed && icon('check', 24),
    p.id === state.drawerId && icon('brush', 28),
    faceImg(p.face, 52)))));
  }

  function renderWord() {
    const { phase, word, mask } = state;
    const box = $('#word');
    $('#word-label').textContent = phase === 'choosing' ? 'Choosing…' : phase === 'reveal' ? 'The word was'
      : !word ? 'Guess this' : drawing() ? 'Draw this' : 'You got it!';
    if (phase === 'choosing' || word) {
      box.textContent = word || '? ? ?';
      box.className = word && word.length > 12 ? 'long' : '';
      return;
    }
    box.className = `blanks${mask.length > 14 ? ' xlong' : mask.length > 9 ? ' long' : ''}`;
    box.replaceChildren(...mask.join('').split(' ').map((w) => el('span', { class: 'blank-word' },
      ...[...w].map((ch) => el('i', ch === '_' ? { class: 'blank' } : { text: ch })),
      el('small', { text: w.length }))));
  }

  function renderGame() {
    const { phase, reveal, choices } = state;
    const artist = byId(state.drawerId) || { name: '', face: faces[0] };
    const mine = drawing();
    const isDrawing = phase === 'drawing';
    $('#round').textContent = state.practice ? 'Practice' : `Round ${state.round} of ${state.settings.rounds}`;
    $('#turn').textContent = phase === 'reveal' ? 'Turn over!'
      : mine ? (isDrawing ? 'You are drawing!' : 'Your turn!') : `${artist.name} is ${phase}`;
    renderWord();
    renderPlayers();
    $('#toolbar').hidden = !mine || !isDrawing;
    $('.play').classList.toggle('artist', mine && isDrawing);
    $('#who').hidden = !isDrawing || mine;
    $('#who').replaceChildren(faceImg(artist.face, 32), `${artist.name} is drawing`);
    $('#hint').hidden = !isDrawing || Boolean(state.word) || !state.hintsShown;
    $('#hint').textContent = `Hint unlocked: ${(state.mask || []).filter((ch) => /[a-z0-9]/i.test(ch)).join(', ').toUpperCase()}`;
    $('#rate').hidden = !isDrawing || mine;
    press('[data-rate]', (b) => Number(b.dataset.rate) === state.myRating);
    $('#waiting').hidden = phase !== 'choosing' || mine;
    $('#waiting-face').src = faceUrl(artist.face);
    $('#waiting-text').textContent = `${artist.name} is choosing a word`;
    if (choices && $('#pick').hidden) {
      $('#word-cards').replaceChildren(...choices.map((c, i) => el('button', { class: `word-card ${c.level}`, onclick: () => socket.emit('choose', i) },
        el('span', { class: 'level caps', text: c.level }),
        el('b', { text: c.word, class: c.word.length > 9 ? 'long' : '' }),
        el('span', { class: 'worth', text: `${c.letters} letters${state.practice ? '' : ` · +${c.points} pts`}` }))));
      document.activeElement.blur();
    }
    $('#pick').hidden = !choices;
    $('#reveal').hidden = phase !== 'reveal';
    if (reveal) {
      $('#reveal-word').textContent = `${reveal.word}!`;
      $('#gains').classList.toggle('many', reveal.gains.length > 7);
      $('#gains').replaceChildren(...reveal.gains.map((g) => el('li', {},
        faceImg(g.face, 44),
        el('span', { class: 'body-l', text: g.id === reveal.artistId ? `${g.name} (artist)` : g.name }),
        el('b', { class: g.gain ? 'plus' : '', text: `+${g.gain}` }))));
    }
    const input = $('#guess-input');
    const blocked = mine && phase !== 'reveal';
    if (blocked) input.value = '';
    input.disabled = blocked;
    $('#guess button').hidden = blocked;
    input.placeholder = blocked ? (isDrawing ? 'No chatting while you draw 😉' : 'No chatting while you pick')
      : !isDrawing ? 'Say something…' : me().guessed ? 'Chat with the others who know…' : 'Type your guess here…';
    $('#chat-title').textContent = state.practice ? 'Practice' : !isDrawing ? 'Chat' : mine ? 'Guesses' : 'Guess the word';
    if (isDrawing && prev && prev.phase !== phase && !mine && !smallScreen.matches && !$('dialog[open]')) input.focus();
  }

  function renderPodium() {
    const { best, fastest, longest, sharpest } = state.results;
    const top = [...state.players].sort((a, b) => b.score - a.score);
    $('#podium').replaceChildren(...[2, 1, 3].filter((n) => top[n - 1]).map((n) => {
      const p = top[n - 1];
      return el('div', { class: `place p${n}` },
        n === 1 && icon('crown-lg', 64),
        faceImg(p.face, n === 1 ? 170 : 140),
        el('b', { class: 'display-m', text: p.name }),
        el('span', { class: 'pts', text: `${p.score} pts` }),
        el('div', { class: 'block', text: p.rank }));
    }));
    $('#best').hidden = !best;
    if (best) {
      new Painter($('#best-canvas')).all(best.items);
      $('#best .caps').textContent = best.likes ? '👍 Most liked drawing' : '🎨 From the gallery';
      $('#best-text').textContent = `“${best.word}” by ${best.by}${best.likes ? ` · ${best.likes} 👍` : ''}`;
    }
    const stats = [
      fastest && ['⚡ Fastest guess', `${fastest.name} · ${Math.max(1, Math.round(fastest.ms / 1000))} s`],
      longest && ['✍ Longest stroke', `${longest.name} · ${(longest.px / 3780).toFixed(1)} m`],
      sharpest && ['🎯 Most words guessed', `${sharpest.name} · ${sharpest.count}`],
    ].filter(Boolean);
    $('#stats').hidden = !stats.length;
    $('#stats').replaceChildren(el('p', { class: 'caps', text: 'Game stats' }),
      ...stats.map(([k, v]) => el('div', {}, el('p', { class: 'body-s', text: k }), el('p', { class: 'display-s', text: v }))));
    $('#save').disabled = !best;
    $('#again').disabled = !isHost();
    $('#again span').textContent = isHost() ? 'Play again!' : 'Waiting for host';
    $('#to-lobby span').textContent = state.isPublic ? 'Leave' : 'Back to lobby';
  }

  let lastSecond = null;
  function tick() {
    if (!state) return;
    const { phase, reveal } = state;
    const left = deadline ? Math.max(0, Math.ceil((deadline - Date.now()) / 1000)) : 0;
    const hurry = deadline && phase === 'drawing' && left <= 10;
    $('#clock').textContent = state.practice ? '∞' : left;
    $('.timer').classList.toggle('hurry', Boolean(hurry));
    if (hurry && left > 0 && left !== lastSecond) Sound.play('tick');
    lastSecond = left;
    if (reveal) $('#next').textContent = `${!reveal.nextId ? 'Final scores' : reveal.nextId === state.you ? 'Next: you draw' : `Next: ${reveal.nextName} draws`} in ${left}…`;
    if (state.isPublic && deadline && phase === 'lobby') $('#start span').textContent = `Starting in ${left}…`;
    if (state.isPublic && deadline && phase === 'gameover') $('#again span').textContent = `Next game in ${left}…`;
  }
  setInterval(tick, 200);

  function sounds() {
    if (!prev) return;
    const guessed = (s) => s.players.filter((p) => p.guessed).length;
    if (state.phase !== prev.phase) {
      if (state.choices) Sound.play('turn');
      if (state.phase === 'reveal') Sound.play(state.reveal.reason === 'all' || me().guessed ? 'good' : 'bad');
      if (state.phase === 'gameover') Sound.play('win');
    } else if (state.phase === 'drawing' && guessed(state) > guessed(prev)) Sound.play('correct');
    if (state.players.length > prev.players.length) Sound.play('join');
    if (state.players.length < prev.players.length) Sound.play('leave');
  }

  function addMessage({ type, name, text }) {
    if (muted.has(name) && ['guess', 'inside'].includes(type)) return;
    const box = $('.messages');
    box.append(el('p', { class: `msg ${type}` }, el('b', { text: name }), ' ', el('span', { text })));
    box.scrollTop = box.scrollHeight;
  }
  on('#guess', 'submit', (form, e) => {
    e.preventDefault();
    socket.emit('chat', $('#guess-input').value);
    $('#guess-input').value = '';
  });

  const inviteUrl = () => `${location.origin}/r/${state.code}`;
  function copyInvite() {
    const t = el('textarea', { style: 'position:fixed;opacity:0' });
    t.value = inviteUrl();
    document.body.append(t);
    t.select();
    document.execCommand('copy');
    t.remove();
    toast('Invite link copied!');
  }
  click('[data-invite]', copyInvite);
  click('#invite', (field) => field.select());
  on('[data-setting]', 'change', ({ value, dataset: { setting } }) => socket.emit('settings', { [setting]: Number(value) }));
  on('[name=difficulty]', 'change', (r) => socket.emit('settings', { difficulty: r.value }));
  on('#showCamera', 'change', (box) => socket.emit('settings', { showCamera: box.checked }));
  click('#notice-ok', () => socket.emit('camera:ok'));
  on('#dlg-notice', 'cancel', (d, e) => e.preventDefault());
  click('#start, #again', () => socket.emit('start', {}, (res) => { if (!res.ok) toast(res.message); }));
  const leave = () => { socket.emit('leave'); goHome(); };
  click('[data-leave]', leave);
  click('#to-lobby', () => {
    if (state.isPublic) leave();
    else if (isHost()) socket.emit('lobby');
    else { showLobby = true; render(); }
  });

  click('#save', () => socket.emit('gallery', {}, (list) => {
    const cols = Math.min(3, list.length);
    const [W, H, gap] = [526, 364, 30];
    const sheet = el('canvas', { width: cols * (W + gap) + gap, height: Math.ceil(list.length / cols) * (H + 56 + gap) + gap });
    const ctx = sheet.getContext('2d');
    ctx.fillStyle = '#8e24b8';
    ctx.fillRect(0, 0, sheet.width, sheet.height);
    Object.assign(ctx, { fillStyle: '#fff', textAlign: 'center', font: '800 26px Nunito, sans-serif' });
    const one = el('canvas');
    list.forEach((d, i) => {
      const x = gap + (i % cols) * (W + gap);
      const y = gap + Math.floor(i / cols) * (H + 56 + gap);
      new Painter(one).all(d.items);
      ctx.drawImage(one, x, y, W, H);
      ctx.fillText(`“${d.word}” by ${d.by}`, x + W / 2, y + H + 38, W);
    });
    el('a', { href: sheet.toDataURL(), download: `air-scribble-${state.code}.png` }).click();
  }));

  function setTool(change) {
    Object.assign(board, change);
    ['color', 'size', 'tool'].forEach((k) => press(`[data-${k}]`, (b) => b.dataset[k] === String(board[k])));
  }
  click('[data-color]', (b) => setTool({ color: Number(b.dataset.color), tool: board.tool === 'eraser' ? 'brush' : board.tool }));
  click('[data-size]', (b) => setTool({ size: Number(b.dataset.size) }));
  click('[data-tool]', (b) => setTool({ tool: b.dataset.tool }));
  click('[data-op]', (b) => board.act([b.dataset.op]));
  click('[data-skip]', () => socket.emit('skip'));
  click('[data-rate]', (b) => socket.emit('rate', Number(b.dataset.rate)));
  setTool({});

  document.addEventListener('keydown', (e) => {
    if (!state || $('dialog[open]') || e.target.matches('input:not(:disabled), select')) return;
    const key = e.key.toLowerCase();
    if (state.choices && ['1', '2', '3'].includes(key)) socket.emit('choose', Number(key) - 1);
    if (!board.enabled) return;
    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl && ['z', 'y'].includes(key)) board.act([key === 'y' || e.shiftKey ? 'r' : 'u']);
    const tool = !ctrl && { b: 'brush', f: 'fill', e: 'eraser' }[key];
    if (tool) setTool({ tool });
  });

  let target = null;
  function playerDialog(p) {
    target = p;
    $('#dlg-player img').src = faceUrl(p.face);
    $('#dlg-player h2').textContent = p.name;
    $('#mute').textContent = muted.has(p.name) ? 'Unmute' : 'Mute';
    $('#kick').textContent = isHost() ? 'Kick' : 'Vote kick';
    $('#kick').disabled = !isHost() && state.players.length < 3;
    $('#dlg-player').showModal();
  }
  click('#mute', () => {
    const { name } = target;
    if (!muted.delete(name)) muted.add(name);
    toast(muted.has(name) ? `${name} is muted for you.` : `You can see ${name}'s messages again.`);
    if (!drawing()) camera.noArtist();
    $('#dlg-player').close();
  });
  click('#kick', () => { socket.emit('kick', target.id); $('#dlg-player').close(); });
  click('[data-dialog]', (b) => $(`#dlg-${b.dataset.dialog}`).showModal());
  click('dialog:not(#dlg-notice)', (d, e) => { if (e.target === d) d.close(); });

  function setSound(change) {
    Object.assign(Sound, change).save();
    press('.sound-toggle', () => !Sound.muted);
    $('#volume').value = Sound.volume;
  }
  click('.sound-toggle', () => { setSound({ muted: !Sound.muted }); Sound.play('join'); });
  on('#volume', 'change', (range) => { setSound({ volume: Number(range.value) }); Sound.play('join'); });
  setSound({});
  socket.connect();
})();
