(() => {
  'use strict';

  const edgeNames = { front: 'Frente', back: 'Fundo', left: 'Esquerda', right: 'Direita' };
  const positions = {
    none: 'Sem recorte previsto', pending: 'Posição a definir',
    left: 'À esquerda', center: 'Ao centro', right: 'À direita'
  };
  const localStyles = new URL('oficina-piloto.css', document.currentScript?.src || document.baseURI).href;
  let activeDialog = null;

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function millimeters(value, optional = false) {
    if (!Number.isSafeInteger(value) || value < 0 || (!optional && value === 0)) return 'A confirmar';
    if (optional && value === 0) return 'Sem previsão';
    return value.toLocaleString('pt-BR') + ' mm';
  }

  function referenceList(entries) {
    const list = element('dl', 'gs-medicao-referencias');
    for (const [name, value] of entries) {
      const row = element('div');
      row.append(element('dt', '', name), element('dd', '', value));
      list.append(row);
    }
    return list;
  }

  function selectedEdges(edges) {
    const selected = [];
    const undecided = [];
    for (const [key, label] of Object.entries(edgeNames)) {
      if (edges?.[key] === true) selected.push(label);
      else if (edges?.[key] !== false) undecided.push(label);
    }
    const parts = [];
    if (selected.length) parts.push(selected.join(', '));
    if (undecided.length) parts.push('A confirmar (' + undecided.join(', ') + ')');
    return parts.join(' · ') || 'Nenhuma indicada';
  }

  function blankField(label, wide = false) {
    const field = element('div', 'gs-medicao-campo' + (wide ? ' gs-medicao-largo' : ''));
    field.append(element('span', '', label), element('div', 'gs-medicao-linha'));
    return field;
  }

  function section(title) {
    const block = element('section', 'gs-medicao-secao');
    block.append(element('h3', '', title));
    return block;
  }

  function sheet(number, piece, project) {
    const page = element('article', 'gs-medicao-folha');
    page.append(element('p', 'gs-medicao-marca', 'Granilar Sul Marmoraria · Uso interno'),
      element('h2', '', 'Ficha de medição'),
      element('p', 'gs-medicao-identidade', 'Proposta nº ' + number + ' · Item ' + piece + ' · Bancada reta'),
      element('p', 'gs-medicao-destino', 'Preencha à mão na obra. A liberação da produção depende de conferência técnica posterior.'));

    const references = section('Dados da proposta para conferência');
    const material = typeof project.material === 'string' ? project.material.trim() : '';
    const position = key => Object.hasOwn(positions, key) ? positions[key] : 'A confirmar';
    references.append(referenceList([
      ['Material proposto', material || 'A confirmar'],
      ['Comprimento', millimeters(project.lengthMm)],
      ['Profundidade', millimeters(project.depthMm)],
      ['Espessura', millimeters(project.thicknessMm)],
      ['Altura da rodabanca', millimeters(project.backsplashMm, true)],
      ['Altura da saia', millimeters(project.apronMm, true)],
      ['Bordas com acabamento', selectedEdges(project.edges)],
      ['Recorte de cuba', position(project.cutouts?.sink)],
      ['Recorte de cooktop', position(project.cutouts?.cooktop)]
    ]), element('p', 'gs-medicao-orientacao', 'Esquerda e direita consideram quem está de frente para a bancada.'));

    const onsite = section('Medição final em obra');
    const fields = element('div', 'gs-medicao-campos');
    fields.append(blankField('Identificação da peça em obra', true),
      blankField('Comprimento final (mm)'), blankField('Profundidade final (mm)'),
      blankField('Espessura final (mm)'), blankField('Material conferido'),
      blankField('Altura da rodabanca (mm)'), blankField('Altura da saia (mm)'),
      blankField('Bordas e acabamento por lado', true),
      blankField('Cuba · modelo ou gabarito'), blankField('Cooktop · modelo ou gabarito'));
    onsite.append(fields);

    const sketch = section('Croqui e decisões em obra');
    sketch.append(element('p', 'gs-medicao-orientacao', 'Indique frente, posição e cotas dos recortes em mm, emendas e pendências.'),
      element('div', 'gs-medicao-croqui'));
    const signatures = element('div', 'gs-medicao-campos gs-medicao-registro');
    signatures.append(blankField('Responsável pela medição'), blankField('Data da medição'));
    page.append(references, onsite, sketch, signatures);
    return page;
  }

  function setupPrint(dialog, pages, number, button) {
    const frame = element('iframe', 'gs-medicao-impressora');
    frame.title = 'Impressão da ficha de medição';
    frame.tabIndex = -1;
    frame.setAttribute('aria-hidden', 'true');
    dialog.append(frame);
    const doc = frame.contentDocument;
    doc.documentElement.lang = 'pt-BR';
    doc.title = 'Ficha de medição — Proposta ' + number;
    doc.body.className = 'gs-medicao-documento';
    doc.body.append(doc.importNode(pages, true));
    const margins = doc.createElement('style');
    margins.textContent = '@page { size: A4; margin: 12mm; }';
    doc.head.append(margins);

    // A standalone preview may inline the sheet. Copy only this module's rules.
    const css = [];
    for (const style of document.styleSheets) {
      if (style.href && !style.href.includes('oficina-piloto.css')) continue;
      try {
        for (const rule of style.cssRules) {
          if (rule.cssText.includes('.gs-medicao-')) css.push(rule.cssText);
        }
      } catch { /* Local file viewers may prevent access to CSS rules. */ }
    }
    let useMainWindow = false;
    if (css.length) {
      const style = doc.createElement('style');
      style.textContent = css.join('\n');
      doc.head.append(style);
      button.disabled = false;
    } else {
      const style = doc.createElement('link');
      style.rel = 'stylesheet';
      style.href = document.querySelector('link[href*="oficina-piloto.css"]')?.href || localStyles;
      style.onload = () => { button.disabled = false; };
      style.onerror = () => {
        // Printing the current modal uses the already displayed sheet.
        button.disabled = false;
        useMainWindow = true;
      };
      doc.head.append(style);
    }
    button.onclick = () => {
      if (useMainWindow || !doc.styleSheets.length) return window.print();
      try {
        frame.contentWindow.focus();
        frame.contentWindow.print();
      } catch { window.print(); }
    };
  }

  function open(quote) {
    if (activeDialog) activeDialog.close();
    const trigger = document.activeElement;
    const dialog = element('dialog', 'gs-medicao-dialog');
    dialog.setAttribute('aria-labelledby', 'gs-medicao-titulo');
    const bar = element('div', 'gs-medicao-barra');
    const heading = element('h2', '', 'Conferência em obra');
    heading.id = 'gs-medicao-titulo';
    const buttons = element('div', 'gs-medicao-acoes');
    const close = element('button', 'gs-medicao-fechar', 'Fechar');
    close.type = 'button';
    close.addEventListener('click', () => dialog.close());
    buttons.append(close);
    bar.append(heading, buttons);
    dialog.append(bar);

    const number = String(quote?.number ?? '').trim();
    const saved = /^\d{1,16}$/.test(number);
    const pages = element('div', 'gs-medicao-paginas');
    if (saved && Array.isArray(quote?.items)) {
      quote.items.forEach((item, index) => {
        const raw = item?.projeto_bancada;
        if (!raw || raw.version !== 1 || raw.type !== 'straight') return;
        pages.append(sheet(number, String(index + 1).padStart(2, '0'), raw));
      });
    }
    const printable = pages.childElementCount > 0;
    const print = element('button', 'gs-medicao-imprimir', 'Imprimir ficha');
    if (printable) {
      print.type = 'button';
      print.disabled = true;
      buttons.prepend(print);
      dialog.append(element('p', 'gs-medicao-ajuda', 'Uma folha por item com bancada reta. Para peças repetidas no mesmo item, imprima uma cópia por peça.'), pages);
    } else {
      dialog.append(element('p', 'gs-medicao-ajuda', saved
        ? 'Este orçamento ainda não tem bancada reta configurada. Vincule o desenho a um item e salve a proposta para emitir a ficha.'
        : 'Salve a proposta com uma bancada reta configurada para emitir a ficha de medição.'));
    }
    dialog.addEventListener('close', () => {
      dialog.remove();
      if (activeDialog !== dialog) return;
      activeDialog = null;
      document.body.classList.remove('gs-medicao-aberta');
      if (trigger?.isConnected) trigger.focus({preventScroll: true});
    }, {once: true});
    document.body.append(dialog);
    activeDialog = dialog;
    document.body.classList.add('gs-medicao-aberta');
    dialog.showModal();
    if (printable) setupPrint(dialog, pages, number, print);
    close.focus({preventScroll: true});
  }

  window.GranilarOficina = {open};
})();
