(() => {
  // Origem da visita (R35): desligada até a Política 1.5. Apaga o valor gravado pela versão de 14/12, se ainda houver.
  try { sessionStorage.removeItem('adremai-ref'); } catch {}
  const form = document.querySelector('.lista-form');
  if (form) iniciarFormulario(form);
  iniciarDialogo(form);
  iniciarRolagem();

  function iniciarDialogo(form) {
    const dialog = document.querySelector('#lista-dialog');
    if (!dialog || !form || typeof dialog.showModal !== 'function') return;
    const input = form.elements.email;
    let opener;
    document.querySelectorAll('[data-open-lista]').forEach(trigger => {
      trigger.setAttribute('aria-haspopup', 'dialog');
      trigger.addEventListener('click', event => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        opener = trigger;
        if (!form.classList.contains('enviando')) limparEstado(form);
        dialog.showModal();
        input.focus();
      });
    });
    dialog.querySelector('.lista-close').addEventListener('click', () => dialog.close());
    // Clique no fundo escuro fecha; Escape já fecha pelo próprio <dialog>.
    dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
    dialog.addEventListener('close', () => opener?.focus({ preventScroll: true }));
  }

  function limparEstado(form) {
    form.classList.remove('sucesso', 'erro');
    form.querySelector('[role=status]').textContent = '';
    form.elements.email.removeAttribute('aria-invalid');
  }

  function iniciarFormulario(form) {
    form.noValidate = true; // com JS, a validação e as mensagens são nossas
    const verificacao = criarVerificacao(form);
    form.addEventListener('focusin', () => verificacao.preparar(), { once: true });
    const input = form.elements.email;
    const submit = form.querySelector('[type=submit]');
    const status = form.querySelector('[role=status]');
    const mensagens = {
      email: 'Confira o e-mail: parece que falta alguma coisa.',
      limite: 'Muitas tentativas seguidas. Espere um minuto e tente de novo.',
      verificacao: 'Não conseguimos confirmar que você não é um robô. Tente de novo.',
      padrao: 'Não conseguimos confirmar sua inscrição. Tente de novo em instantes.',
    };
    input.addEventListener('input', () => {
      if (form.classList.contains('erro')) limparEstado(form);
    });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (submit.disabled) return;
      limparEstado(form);
      if (!input.checkValidity()) {
        form.classList.add('erro');
        input.setAttribute('aria-invalid', 'true');
        status.textContent = mensagens.email;
        input.focus();
        return;
      }
      submit.disabled = true;
      input.readOnly = true;
      form.classList.add('enviando');
      status.textContent = 'Enviando…';
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 12000);
      try {
        const dados = new URLSearchParams(new FormData(form));
        dados.set('cf-turnstile-response', await verificacao.token());
        const response = await fetch(form.action, {
          method: 'POST',
          headers: { Accept: 'application/json' },
          body: dados,
          signal: controller.signal,
        });
        const resposta = await response.json().catch(() => ({}));
        if (!response.ok || resposta.ok !== true) throw new Error(resposta.erro || 'padrao');
        form.reset();
        form.classList.add('sucesso');
        status.textContent = 'Quase lá! Enviamos um link para o seu e-mail. Clique nele para confirmar a inscrição (vale por 7 dias; confira também o spam).';
      } catch (erro) {
        const motivo = erro instanceof Error ? erro.message : 'padrao';
        form.classList.add('erro');
        if (motivo === 'email') input.setAttribute('aria-invalid', 'true');
        status.textContent = mensagens[motivo] || mensagens.padrao;
      } finally {
        verificacao.reiniciar();
        clearTimeout(timeout);
        form.classList.remove('enviando');
        input.readOnly = false;
        submit.disabled = false;
      }
    });
  }

  // Cloudflare Turnstile: o script só carrega quando o visitante chega no formulário.
  function criarVerificacao(form) {
    const caixa = form.querySelector('.lista-ts');
    const local = ['localhost', '127.0.0.1'].includes(location.hostname);
    const sitekey = local ? '1x00000000000000000000BB' : form.dataset.sitekey; // chave de teste oficial no localhost
    let carregando, widget, pendente;
    function carregar() {
      if (!carregando) {
        carregando = new Promise((resolve, reject) => {
          window.adremaiTurnstile = () => resolve(window.turnstile);
          const s = document.createElement('script');
          s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=adremaiTurnstile';
          s.async = true;
          s.onerror = () => { carregando = null; reject(new Error('verificacao')); };
          document.head.append(s);
        });
      }
      return carregando;
    }
    async function garantirWidget() {
      const ts = await carregar();
      if (widget === undefined) {
        widget = ts.render(caixa, {
          sitekey, action: 'lista', execution: 'execute', appearance: 'interaction-only', language: 'pt-br',
          callback: t => { pendente?.resolve(t); pendente = null; },
          'error-callback': () => { pendente?.reject(new Error('verificacao')); pendente = null; },
          'expired-callback': () => ts.reset(widget),
        });
      }
      return ts;
    }
    return {
      preparar() { if (sitekey) garantirWidget().catch(() => {}); },
      async token() {
        if (!sitekey) throw new Error('padrao');
        const ts = await garantirWidget();
        const existente = ts.getResponse(widget);
        if (existente) return existente;
        return new Promise((resolve, reject) => {
          pendente = { resolve, reject };
          ts.execute(widget);
          setTimeout(() => { if (pendente) { pendente = null; reject(new Error('verificacao')); } }, 30000);
        });
      },
      reiniciar() { if (widget !== undefined) window.turnstile?.reset(widget); },
    };
  }

  function iniciarRolagem() {
    const section = document.querySelector('#lista');
    if (!section) return;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let visible = false;
    let pending = 0;
    function draw() {
      pending = 0;
      const box = section.getBoundingClientRect();
      // Termina o efeito com a chamada já bem dentro da tela.
      const distance = Math.min(box.height, innerHeight) * 0.85;
      const progress = Math.max(0, Math.min(1, (innerHeight - box.top) / distance));
      section.style.setProperty('--scroll-progress', reduced.matches ? 1 : progress.toFixed(4));
    }
    function schedule() {
      if (visible && !pending) pending = requestAnimationFrame(draw);
    }
    new IntersectionObserver(entries => {
      visible = entries[0].isIntersecting;
      schedule();
    }).observe(section);
    addEventListener('scroll', schedule, { passive: true });
    addEventListener('resize', schedule);
    reduced.addEventListener('change', schedule);
  }
})();
