(() => {
  'use strict';

  const cards = new WeakMap();
  const fieldNames = {
    lengthMm: 'Comprimento',
    depthMm: 'Profundidade',
    thicknessMm: 'Espessura da pedra',
    backsplashMm: 'Altura da rodabanca traseira',
    apronMm: 'Altura da saia frontal'
  };
  const edgeLabels = { front: 'Frente', back: 'Fundo', left: 'Esquerda', right: 'Direita' };
  const cutoutLabels = { sink: 'Cuba', cooktop: 'Cooktop' };
  const positions = {
    unspecified: 'Não informado', none: 'Sem recorte', pending: 'Com recorte, posição a definir',
    left: 'À esquerda', center: 'Ao centro', right: 'À direita'
  };
  const number = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 6 });
  const centimetre = value => number.format(value / 10);
  const html = value => String(value).replace(/[&<>"']/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[ch]);
  const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
  const integerMm = value => Number.isSafeInteger(value) && value > 0 ? value : null;

  function normalize(raw) {
    if (!raw || raw.type !== 'straight' || raw.version !== 1) return null;
    const project = { version: 1, type: 'straight' };
    for (const name of Object.keys(fieldNames)) project[name] = integerMm(raw[name]);
    project.material = typeof raw.material === 'string' ? raw.material.trim() : '';
    project.edges = {};
    for (const edge of Object.keys(edgeLabels)) project.edges[edge] = raw.edges?.[edge] === true;
    project.cutouts = {};
    for (const cutout of Object.keys(cutoutLabels)) {
      const position = raw.cutouts?.[cutout];
      project.cutouts[cutout] = typeof position === 'string' && own(positions, position) ? position : 'unspecified';
    }
    return project;
  }

  function amounts(raw) {
    const project = normalize(raw);
    if (!project) return { areaM2: null, edgeM: null };
    const { lengthMm, depthMm, edges } = project;
    const longs = Number(edges.front) + Number(edges.back);
    const shorts = Number(edges.left) + Number(edges.right);
    const missingEdge = (longs && !lengthMm) || (shorts && !depthMm);
    return {
      areaM2: lengthMm && depthMm ? lengthMm * depthMm / 1e6 : null,
      edgeM: missingEdge ? null : (longs * (lengthMm || 0) + shorts * (depthMm || 0)) / 1000
    };
  }

  function parseLength(text, factor) {
    const token = String(text).trim();
    if (!/^\d+(?:[.,]\d+)?$/.test(token)) return null;
    const scaled = Number(token.replace(',', '.')) * factor;
    const rounded = Math.round(scaled);
    return Math.abs(scaled - rounded) < 1e-7 ? integerMm(rounded) : null;
  }

  const plain = value => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  function measurePair(text) {
    const source = plain(text);
    const pattern = /(\d+(?:[.,]\d+)?)\s*(mm\b|cm\b|m\b|milimetros?\b|centimetros?\b|metros?\b)?\s*(?:[x×]|\bpor\b)\s*(\d+(?:[.,]\d+)?)\s*(mm\b|cm\b|m\b|milimetros?\b|centimetros?\b|metros?\b)?/g;
    const candidates = new Map();
    for (const match of source.matchAll(pattern)) {
      if (!match[2] && !match[4]) continue;
      if (/\d[.]\d{3}$/.test(match[1]) || /\d[.]\d{3}$/.test(match[3])) continue;
      // An opening or accessory can have its own pair of dimensions in the same dictation.
      const before = source.slice(0, match.index).split(/[;\n]/).pop();
      const labels = [...before.matchAll(/\b(?:bancada|tampo|cuba|cooktop|fogao|recorte|abertura|furo|rodabanca|saia|ilha|nicho|sobra|chapa)\b/g)];
      if (labels.length && !['bancada', 'tampo'].includes(labels[labels.length - 1][0])) continue;
      const after = source.slice(match.index + match[0].length);
      if (/^\s*(?:(?:da|do|de|para a?|para o?)\s+)(?:cuba|cooktop|recorte|rodabanca|saia)\b/.test(after)) continue;
      const factor = unit => unit === 'mm' || unit.startsWith('mili') ? 1 : unit === 'cm' || unit.startsWith('centi') ? 10 : 1000;
      const length = parseLength(match[1], factor(match[2] || match[4]));
      const depth = parseLength(match[3], factor(match[4] || match[2]));
      if (length && depth) candidates.set(length + '/' + depth, [length, depth]);
    }
    return candidates.size === 1 ? [...candidates.values()][0] : null;
  }

  function mentionedCutout(text, kind) {
    const source = plain(text);
    const word = kind === 'sink' ? 'cuba' : 'cooktop';
    const term = new RegExp('\\b' + word + '\\b', 'g');
    const matches = [...source.matchAll(term)];
    if (matches.length !== 1) return null;
    const match = matches[0];
    const before = source.slice(0, match.index).split(/[.;,\n]/).pop();
    const after = source.slice(match.index + word.length);
    if (/\b(?:sem|nenhum[a]?|nao)\b/.test(before) || /^\s*(?:ou|opcional)\b/.test(after)) return null;
    const side = after.match(/^\s*(?:(?:mais\s+)?(?:a|ao|no|na|do lado|no lado)\s+)?(esquerda|esquerdo|direita|direito|centro|meio|centralizad[oa])\b/);
    if (side) return side[1].startsWith('esquerd') ? 'left' : side[1].startsWith('direit') ? 'right' : 'center';
    return /\b(?:com|para)\s+(?:a\s+|o\s+|uma?\s+)?$/.test(before) ? 'pending' : null;
  }

  function harvest(card, state) {
    const description = card.querySelector('.desc')?.value || '';
    const details = card.querySelector('.detail')?.value || '';
    const text = [description, details].filter(Boolean).join('; ');
    const pair = measurePair(text);
    const fields = state.fields;
    let changed = false;
    if (pair && !fields.lengthMm.value.trim() && !fields.depthMm.value.trim()) {
      fields.lengthMm.value = centimetreInput(pair[0]);
      fields.depthMm.value = centimetreInput(pair[1]);
      changed = true;
    }
    for (const name of Object.keys(cutoutLabels)) {
      const position = mentionedCutout(text, name);
      if (position && fields[name].value === 'unspecified') {
        fields[name].value = position;
        changed = true;
      }
    }
    state.feedback.textContent = changed ? 'Dados aproveitados. Confira as medidas e os lados.' :
      'Campos mantidos. Para aproveitar medidas vazias, informe um único par com unidade, como 240 × 60 cm.';
    redraw(card, state);
  }

  // Input values omit thousands separators to allow direct editing.
  const centimetreInput = mm => mm === null ? '' : String(mm / 10).replace('.', ',');
  const fixed = value => Number(value.toFixed(2));
  const line = (x1, y1, x2, y2, color, width = 1) =>
    `<line x1="${fixed(x1)}" y1="${fixed(y1)}" x2="${fixed(x2)}" y2="${fixed(y2)}" stroke="${color}" stroke-width="${width}"/>`;
  const svgText = (x, y, text, extra = '') =>
    `<text x="${fixed(x)}" y="${fixed(y)}" ${extra} font-family="Arial,sans-serif" font-size="13" fill="#292925" text-anchor="middle">${html(text)}</text>`;

  function markers(project) {
    const out = [];
    for (const [key, value] of Object.entries(project.cutouts)) {
      if (['left', 'center', 'right'].includes(value)) {
        out.push({ key, fraction: { left: .22, center: .5, right: .78 }[value], depth: .50, label: key === 'sink' ? 'C' : 'F' });
      }
    }
    if (out.length === 2 && out[0].fraction === out[1].fraction) {
      out[0].fraction -= .075;
      out[1].fraction += .075;
    }
    return out;
  }

  function marker(x, y, label) {
    return `<circle cx="${fixed(x)}" cy="${fixed(y)}" r="8" fill="#fff" stroke="#45413d" stroke-dasharray="2 2"/>` +
      svgText(x, y + 3.5, label, 'style="font-size:10px;font-weight:bold"');
  }

  function plan(project) {
    const { lengthMm: length, depthMm: depth, edges } = project;
    const scale = Math.min(250 / length, 87 / depth);
    const width = length * scale, height = depth * scale;
    const x = 174 - width / 2, y = 86 - height / 2, right = x + width, front = y + height;
    const guide = '#716c65', edge = '#982c3d', ink = '#34332f';
    const sections = [
      `<rect x="${fixed(x)}" y="${fixed(y)}" width="${fixed(width)}" height="${fixed(height)}" fill="#e8e5e0" stroke="${ink}"/>`,
      line(x, y - 4, x, y - 16, guide), line(right, y - 4, right, y - 16, guide),
      line(x, y - 10, right, y - 10, guide), svgText(x + width / 2, y - 18, centimetre(length) + ' cm'),
      line(right + 4, y, right + 17, y, guide), line(right + 4, front, right + 17, front, guide),
      line(right + 10, y, right + 10, front, guide),
      svgText(0, 0, centimetre(depth) + ' cm', `transform="translate(${fixed(right + 27)} ${fixed(y + height / 2)}) rotate(-90)"`),
      svgText(x + width / 2, front + 19, 'Frente', 'style="font-size:11px"')
    ];
    if (edges.front) sections.push(line(x, front, right, front, edge, 3));
    if (edges.back) sections.push(line(x, y, right, y, edge, 3));
    if (edges.left) sections.push(line(x, y, x, front, edge, 3));
    if (edges.right) sections.push(line(right, y, right, front, edge, 3));
    if (width >= 58 && height >= 19) {
      for (const pin of markers(project)) sections.push(marker(x + width * pin.fraction, y + height * pin.depth, pin.label));
    }
    return `<svg class="gbv-diagram" viewBox="0 0 360 159" role="img" aria-label="Planta da bancada de ${centimetre(length)} por ${centimetre(depth)} centímetros, frente na parte inferior">${sections.join('')}</svg>`;
  }

  function volume(project, angle) {
    const { lengthMm: length, depthMm: depth } = project;
    const thickness = project.thicknessMm || 0, back = project.backsplashMm || 0;
    const apron = Math.max(thickness, project.apronMm || 0);
    const yaw = angle * Math.PI / 180;
    const projectPoint = ([x, y, z]) => [x * Math.cos(yaw) + y * Math.sin(yaw), (x * Math.sin(yaw) - y * Math.cos(yaw)) * .45 - z * .89];
    const top = [[0,0,0],[length,0,0],[length,depth,0],[0,depth,0]];
    const faces = [];
    if (back) faces.push({ fill: '#d2ccc4', vertices: [top[3],top[2],[length,depth,back],[0,depth,back]] });
    if (apron) faces.push({ fill: '#b9b2a9', vertices: [top[0],top[1],[length,0,-apron],[0,0,-apron]] });
    if (thickness) faces.push({ fill: '#a49e94', vertices: [top[1],top[2],[length,depth,-thickness],[length,0,-thickness]] });
    faces.push({ fill: '#e8e5e0', vertices: top });
    const corners = faces.flatMap(face => face.vertices.map(projectPoint));
    const xs = corners.map(point => point[0]), ys = corners.map(point => point[1]);
    const minX = Math.min(...xs), minY = Math.min(...ys);
    const width = Math.max(...xs) - minX, height = Math.max(...ys) - minY;
    const scale = Math.min(287 / width, 116 / height);
    const display = vertex => {
      const [x, y] = projectPoint(vertex);
      return [36 + (287 - width * scale) / 2 + (x - minX) * scale, 13 + (116 - height * scale) / 2 + (y - minY) * scale];
    };
    const sections = faces.map(face => {
      const points = face.vertices.map(v => display(v).map(fixed).join(',')).join(' ');
      return `<polygon points="${points}" stroke="#514d47" stroke-width="1" fill="${face.fill}" stroke-linejoin="round"/>`;
    });
    const edgeEnds = { front:[0,1], back:[3,2], left:[0,3], right:[1,2] };
    for (const name of Object.keys(edgeEnds)) {
      if (!project.edges[name]) continue;
      const [a,b] = edgeEnds[name].map(index => display(top[index]));
      sections.push(line(...a, ...b, '#982c3d', 2.6));
    }
    if (Math.min(length, depth) * scale >= 18) {
      for (const pin of markers(project)) sections.push(marker(...display([length * pin.fraction, depth * pin.depth, 0]), pin.label));
    }
    sections.push(svgText(180, 151, 'Vista a partir da frente', 'style="font-size:11px"'));
    return `<svg class="gbv-diagram" viewBox="0 0 360 159" role="img" aria-label="Vista volumétrica ilustrativa da bancada">${sections.join('')}</svg>`;
  }

  function commercialDetails(project) {
    const sizes = [];
    if (project.lengthMm) sizes.push('Comprimento ' + centimetre(project.lengthMm) + ' cm');
    if (project.depthMm) sizes.push('profundidade ' + centimetre(project.depthMm) + ' cm');
    if (project.thicknessMm) sizes.push('espessura ' + centimetre(project.thicknessMm) + ' cm');
    if (project.backsplashMm) sizes.push('rodabanca traseira ' + centimetre(project.backsplashMm) + ' cm');
    if (project.apronMm) sizes.push('saia frontal ' + centimetre(project.apronMm) + ' cm');
    const edges = Object.keys(edgeLabels).filter(edge => project.edges[edge]).map(edge => edgeLabels[edge].toLowerCase());
    const cutouts = Object.keys(cutoutLabels).filter(key => project.cutouts[key] !== 'unspecified').map(key =>
      cutoutLabels[key] + ' — ' + positions[project.cutouts[key]].toLocaleLowerCase('pt-BR'));
    return [sizes.join(' · '), edges.length ? 'Bordas com acabamento — ' + edges.join(', ') : '', cutouts.join(' · ')].filter(Boolean);
  }

  function drawingNote(project) {
    const hasMarkers = markers(project).length > 0;
    return hasMarkers ? 'C = cuba. F = cooktop. Os marcadores indicam apenas o lado aproximado.' : '';
  }

  function previewHTML(raw) {
    const project = normalize(raw);
    if (!project) return '';
    const content = project.lengthMm && project.depthMm ? plan(project) : '<p>Medidas da bancada em aberto.</p>';
    const details = commercialDetails(project).map(text => `<p>${html(text)}</p>`).join('');
    return `<figure class="gbv-print"><figcaption><strong>Prévia da bancada reta</strong>${project.material ? ' · ' + html(project.material) : ''}</figcaption>${content}${details}<p>${drawingNote(project)} Medidas e recortes sujeitos à conferência em obra.</p></figure>`;
  }

  function read(card) {
    const state = cards.get(card);
    if (!state?.enabled) return null;
    const raw = { type: 'straight', version: 1, edges: {}, cutouts: {} };
    const material = card.querySelector('.material');
    raw.material = material ? material.value : state.initial.material;
    for (const key of Object.keys(fieldNames)) raw[key] = parseLength(state.fields[key].value, 10);
    for (const edge of Object.keys(edgeLabels)) raw.edges[edge] = state.fields[edge].checked;
    for (const cutout of Object.keys(cutoutLabels)) raw.cutouts[cutout] = state.fields[cutout].value;
    return normalize(raw);
  }

  function validate(card) {
    const state = cards.get(card);
    if (!state?.enabled) return '';
    for (const [key, label] of Object.entries(fieldNames)) {
      const input = state.fields[key];
      if (input.value.trim() && parseLength(input.value, 10) === null) {
        return `${label}: informe centímetros positivos com precisão de até 1 mm.`;
      }
    }
    return '';
  }

  function redraw(card, state) {
    const project = read(card);
    for (const key of Object.keys(fieldNames)) {
      const node = state.fields[key];
      const invalid = node.value.trim() && project[key] === null;
      node.setAttribute('aria-invalid', invalid ? 'true' : 'false');
    }
    state.issue.textContent = validate(card);
    const quantity = amounts(project);
    const volumeMode = state.view === 'volume';
    for (const button of state.viewButtons) button.setAttribute('aria-pressed', String(button.dataset.view === state.view));
    state.angleBox.hidden = !volumeMode;
    if (project.lengthMm && project.depthMm) {
      state.diagram.innerHTML = volumeMode ? volume(project, Number(state.angle.value)) : plan(project);
      state.toggleText.textContent = `${centimetre(project.lengthMm)} × ${centimetre(project.depthMm)} cm`;
    } else {
      state.diagram.textContent = 'Informe comprimento e profundidade para ver a peça.';
      state.toggleText.textContent = 'Em preenchimento';
    }
    const legend = drawingNote(project);
    const hasEdges = Object.values(project.edges).some(Boolean);
    state.legend.textContent = [hasEdges ? 'Linhas em vinho indicam as bordas com acabamento.' : '', legend,
      volumeMode ? 'A cor é ilustrativa.' : ''].filter(Boolean).join(' ');
    state.area.textContent = quantity.areaM2 === null ? 'A definir' : number.format(quantity.areaM2) + ' m²';
    state.edge.textContent = quantity.edgeM === null ? 'A definir' : number.format(quantity.edgeM) + ' m';
  }

  function labelledMeasure(key) {
    return `<label>${fieldNames[key]} (cm)<input type="text" inputmode="decimal" autocomplete="off" data-field="${key}"></label>`;
  }

  function buildEditor(card, state) {
    const fields = state.fields;
    const edgeChoices = Object.entries(edgeLabels).map(([key,label]) =>
      `<label><input type="checkbox" data-field="${key}">${label}</label>`).join('');
    const choices = Object.entries(positions).map(([value,label]) => `<option value="${value}">${label}</option>`).join('');
    const cutouts = Object.entries(cutoutLabels).map(([key,label]) =>
      `<label>${label}<select data-field="${key}">${choices}</select></label>`).join('');
    const editor = state.editor;
    editor.innerHTML = `
      <button class="light gbv-harvest" type="button">Aproveitar medidas e recortes do item</button>
      <p class="gbv-feedback" role="status"></p>
      <div class="gbv-grid">${['lengthMm','depthMm','thicknessMm'].map(labelledMeasure).join('')}</div>
      <fieldset><legend>Bordas com acabamento</legend><div class="gbv-edges">${edgeChoices}</div></fieldset>
      <fieldset><legend>Posição dos recortes</legend><p>Considere a peça vista de frente.</p><div class="gbv-grid">${cutouts}</div></fieldset>
      <details class="gbv-extras"><summary>Rodabanca e saia</summary><div class="gbv-grid">${labelledMeasure('backsplashMm')}${labelledMeasure('apronMm')}</div></details>
      <p class="gbv-issue" role="status"></p>
      <div class="gbv-view"><div class="gbv-views" role="group" aria-label="Vista do desenho">
        <button class="light" type="button" data-view="plan">Planta cotada</button><button class="light" type="button" data-view="volume">Vista 3D</button>
      </div><div class="gbv-drawing"></div><label class="gbv-angle" hidden>Girar a vista<input type="range" min="12" max="70" value="32"></label><p class="gbv-legend"></p></div>
      <dl class="gbv-amounts"><div><dt>Área bruta do tampo</dt><dd data-amount="area"></dd></div><div><dt>Bordas marcadas</dt><dd data-amount="edge"></dd></div></dl>
      <button class="light gbv-remove" type="button">Retirar desenho deste item</button>`;
    for (const input of editor.querySelectorAll('[data-field]')) fields[input.dataset.field] = input;
    for (const key of Object.keys(fieldNames)) fields[key].value = centimetreInput(state.initial[key]);
    for (const edge of Object.keys(edgeLabels)) fields[edge].checked = state.initial.edges[edge];
    for (const cutout of Object.keys(cutoutLabels)) fields[cutout].value = state.initial.cutouts[cutout];
    state.feedback = editor.querySelector('.gbv-feedback');
    state.issue = editor.querySelector('.gbv-issue');
    state.diagram = editor.querySelector('.gbv-drawing');
    state.legend = editor.querySelector('.gbv-legend');
    state.area = editor.querySelector('[data-amount=area]');
    state.edge = editor.querySelector('[data-amount=edge]');
    state.viewButtons = [...editor.querySelectorAll('[data-view]')];
    state.angleBox = editor.querySelector('.gbv-angle');
    state.angle = state.angleBox.querySelector('input');
    editor.addEventListener('input', () => redraw(card, state));
    editor.querySelector('.gbv-harvest').addEventListener('click', () => harvest(card, state));
    for (const button of state.viewButtons) button.addEventListener('click', () => {
      state.view = button.dataset.view;
      redraw(card, state);
    });
    editor.querySelector('.gbv-remove').addEventListener('click', () => {
      state.enabled = false;
      editor.hidden = true;
      state.add.hidden = false;
      state.add.textContent = 'Reanexar desenho';
      state.toggleText.textContent = 'Opcional';
      state.add.focus();
    });
  }

  function mount(card, initialProject) {
    if (!card || cards.has(card)) return;
    const existing = normalize(initialProject);
    const block = document.createElement('details');
    block.className = 'gbv';
    block.innerHTML = '<summary><span>Desenho da bancada</span><small></small></summary><div class="gbv-body"><button type="button" class="light gbv-add">Adicionar bancada reta ao item</button><div class="gbv-editor" hidden></div></div>';
    const state = {
      initial: existing || normalize({ version: 1, type: 'straight' }),
      enabled: Boolean(existing), view: 'plan', fields: {},
      add: block.querySelector('.gbv-add'), editor: block.querySelector('.gbv-editor'), toggleText: block.querySelector('small')
    };
    cards.set(card, state);
    const activate = isNew => {
      if (!state.fields.lengthMm) buildEditor(card, state);
      state.enabled = true;
      state.add.hidden = true;
      state.editor.hidden = false;
      redraw(card, state);
      if (isNew) state.editor.querySelector('.gbv-harvest').focus();
    };
    state.add.addEventListener('click', () => activate(true));
    if (existing) activate(false);
    else state.toggleText.textContent = 'Opcional';
    const footer = card.querySelector('.item-footer');
    if (footer && footer.parentElement === card) card.insertBefore(block, footer);
    else card.append(block);
  }

  window.GranilarBancada = Object.freeze({ mount, read, normalize, validate, amounts, previewHTML });
})();
