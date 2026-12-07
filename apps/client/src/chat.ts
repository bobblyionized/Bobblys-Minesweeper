/** Top-left chat box: server announcements plus your own messages. */
export class Chat {
  readonly el: HTMLElement;
  private log: HTMLElement;
  readonly input: HTMLInputElement;
  private idle = 0;
  private hidden = false;

  constructor(root: HTMLElement, private onSend: (text: string) => void, onFocus: () => void) {
    this.el = document.createElement('div');
    this.el.className = 'chat';
    this.el.innerHTML = `<div class="chat-log"></div><input class="chat-input" maxlength="140" placeholder="To chat click here or press / key" spellcheck="false">`;
    root.appendChild(this.el);
    this.log = this.el.querySelector('.chat-log')!;
    this.input = this.el.querySelector('.chat-input')!;
    this.input.addEventListener('focus', () => { this.wake(); onFocus(); });
    this.input.addEventListener('blur', () => this.el.classList.remove('typing'));
    this.input.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        const t = this.input.value.trim();
        this.input.value = '';
        if (t) this.onSend(t);
        this.input.blur();
      } else if (e.key === 'Escape') this.input.blur();
    });
    this.el.addEventListener('mouseenter', () => this.wake());
  }

  get typing() { return document.activeElement === this.input; }

  open() {
    if (this.hidden) return;
    this.input.focus();
    this.el.classList.add('typing');
  }

  setVisible(v: boolean) {
    this.hidden = !v;
    this.el.style.display = v ? '' : 'none';
  }

  server(text: string) { this.add('<b class="srv">[SERVER]:</b> ', text); }

  say(name: string, color: string, text: string) {
    this.add(`<b style="color:${safeColor(color)}">${esc(name)}:</b> `, text);
  }

  info(text: string) { this.add('<b class="sys">[SYSTEM]:</b> ', text); }

  clear() { this.log.innerHTML = ''; }

  private add(prefix: string, text: string) {
    const line = document.createElement('div');
    line.className = 'chat-line';
    line.innerHTML = prefix + `<span>${esc(text)}</span>`;
    this.log.appendChild(line);
    while (this.log.children.length > 60) this.log.firstElementChild!.remove();
    this.log.scrollTop = this.log.scrollHeight;
    this.wake();
  }

  private wake() {
    this.idle = 0;
    this.el.classList.add('active');
  }

  tick(dt: number) {
    if (this.typing) { this.idle = 0; return; }
    this.idle += dt;
    if (this.idle > 9) this.el.classList.remove('active');
  }
}

function esc(s: string) {
  return s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

function safeColor(c: string) { return /^#[0-9a-f]{3,8}$/i.test(c) ? c : '#ffffff'; }
