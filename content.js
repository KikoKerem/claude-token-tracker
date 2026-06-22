(function () {
  'use strict';

  const CONFIG = {
    maxTokens: 200000,
    warnAt: 0.75,
    dangerAt: 0.90,
    charsPerToken: 4,
    tokensPerImage: 1500,
    pollInterval: 2500,
  };

  // ── Token estimation ──────────────────────────────────────────────────────────

  function estimateTokens(text) {
    if (!text) return 0;
    return Math.ceil(text.replace(/\s+/g, ' ').trim().length / CONFIG.charsPerToken);
  }

  // ── DOM reading ───────────────────────────────────────────────────────────────

  // Single source of truth for finding message blocks.
  // Claude.ai (confirmed from DOM inspection) has:
  //   - Each message followed by a [aria-label="Message actions"] bar
  //   - Claude responses contain .standard-markdown; human turns do not
  function getMessageBlocks() {
    // Preferred: data-testid (may exist in some versions)
    const humanEls = [...document.querySelectorAll('[data-testid="human-turn"]')];
    const aiEls    = [...document.querySelectorAll('[data-testid="ai-turn"]')];
    if (humanEls.length || aiEls.length) {
      const blocks = [];
      const max = Math.max(humanEls.length, aiEls.length);
      for (let i = 0; i < max; i++) {
        if (humanEls[i]) blocks.push({ role: 'You',    el: humanEls[i] });
        if (aiEls[i])    blocks.push({ role: 'Claude', el: aiEls[i] });
      }
      return blocks;
    }

    // Confirmed pattern: every message has [aria-label="Message actions"],
    // and the message content is its previousElementSibling.
    const actionBars = [...document.querySelectorAll('[aria-label="Message actions"]')];
    if (actionBars.length) {
      return actionBars.map(bar => {
        const content = bar.previousElementSibling;
        if (!content) return null;
        // Claude responses contain .standard-markdown; human turns don't
        const isAI = !!content.querySelector('.standard-markdown') ||
                     !!content.querySelector('[class*="font-claude-response"]');
        return { role: isAI ? 'Claude' : 'You', el: content };
      }).filter(Boolean);
    }

    return [];
  }

  function getConversationText() {
    const blocks = getMessageBlocks();
    if (blocks.length) {
      return blocks.map(b => b.el.innerText || '').join('\n\n');
    }

    // .standard-markdown fallback — at least count AI response tokens
    const markdowns = [...document.querySelectorAll('.standard-markdown')];
    if (markdowns.length) {
      return markdowns.map(el => el.innerText || '').join('\n\n');
    }

    return (document.querySelector('main') || document.body).innerText || '';
  }

  function getStructuredMessages() {
    return getMessageBlocks().map(b => ({ role: b.role, text: b.el.innerText || '' }));
  }

  // ── Attachment detection ──────────────────────────────────────────────────────

  function getImageCount() {
    const blocks = getMessageBlocks();
    const area = blocks.length
      ? blocks[0].el.closest('body') // search whole body if we have message anchors
      : (document.querySelector('main') || document.body);

    return [...area.querySelectorAll('img')].filter(img => {
      const w = img.naturalWidth || img.width || 0;
      const h = img.naturalHeight || img.height || 0;
      return img.src.startsWith('blob:') || (w > 80 && h > 80);
    }).length;
  }

  function hasDocumentAttachments() {
    // Look for file attachment chips/previews in the conversation
    const selectors = [
      '[data-testid*="attachment"]',
      '[data-testid*="file"]',
      '[class*="attachment"]',
      '[class*="filePreview"]',
      '[class*="file-preview"]',
    ];
    return selectors.some(sel => document.querySelector(sel) !== null);
  }

  // ── Handoff summary ───────────────────────────────────────────────────────────

  function generateHandoffPrompt(messages) {
    if (!messages.length) {
      return 'Continuing from a previous conversation that grew too long. Please assist me.';
    }

    const fmt = m => `**${m.role}:** ${m.text.slice(0, 400)}${m.text.length > 400 ? '…' : ''}`;
    const first = messages.slice(0, 3);
    const last  = messages.slice(-4);
    const overlaps = first.some(m => last.includes(m));

    let out = '# Conversation Handoff\n\n';
    out += 'This is a continuation of a long conversation. Here is the context:\n\n';
    out += '## Opening\n' + first.map(fmt).join('\n\n');

    if (!overlaps && messages.length > 6) {
      out += `\n\n*[${messages.length - first.length - last.length} messages omitted]*\n\n`;
      out += '## Most recent\n' + last.map(fmt).join('\n\n');
    }

    out += '\n\n---\n*Please continue with full context from where we left off.*';
    return out;
  }

  // ── Widget ────────────────────────────────────────────────────────────────────

  function createWidget() {
    const w = document.createElement('div');
    w.id = 'ctt-widget';
    w.innerHTML = `
      <div id="ctt-header">
        <span id="ctt-title">Token Tracker</span>
        <button id="ctt-toggle" title="Minimize">−</button>
      </div>
      <div id="ctt-body">
        <div id="ctt-bar-wrap"><div id="ctt-bar" class="ok"></div></div>
        <div id="ctt-stats">
          <span id="ctt-count">~0</span>
          <span id="ctt-max">/ 200k tokens</span>
        </div>
        <div id="ctt-file-warn" class="ctt-hidden">
          ⚠️ Files or images detected — estimate may be lower than actual
        </div>
        <div id="ctt-limit-warn" class="ctt-hidden">
          🔴 Approaching limit — consider handoff
        </div>
        <button id="ctt-export">Export Handoff Summary</button>
      </div>
    `;
    document.body.appendChild(w);

    let minimized = false;
    document.getElementById('ctt-toggle').addEventListener('click', () => {
      minimized = !minimized;
      document.getElementById('ctt-body').style.display = minimized ? 'none' : 'block';
      document.getElementById('ctt-toggle').textContent = minimized ? '+' : '−';
    });

    document.getElementById('ctt-export').addEventListener('click', openExportModal);

    makeDraggable(w, document.getElementById('ctt-header'));
  }

  function makeDraggable(el, handle) {
    let sx, sy, sl, sb;
    handle.style.cursor = 'grab';

    handle.addEventListener('mousedown', e => {
      if (e.target.tagName === 'BUTTON') return;
      sx = e.clientX;
      sy = e.clientY;
      const r = el.getBoundingClientRect();
      sl = r.left;
      sb = window.innerHeight - r.bottom;
      handle.style.cursor = 'grabbing';

      const move = e => {
        el.style.left   = (sl + e.clientX - sx) + 'px';
        el.style.right  = 'auto';
        el.style.bottom = (sb - (e.clientY - sy)) + 'px';
      };
      const up = () => {
        handle.style.cursor = 'grab';
        document.removeEventListener('mousemove', move);
        document.removeEventListener('mouseup', up);
      };
      document.addEventListener('mousemove', move);
      document.addEventListener('mouseup', up);
    });
  }

  function updateWidget(textTokens, imageCount, hasFiles) {
    const total = textTokens + imageCount * CONFIG.tokensPerImage;
    const pct   = Math.min(total / CONFIG.maxTokens, 1);

    const bar       = document.getElementById('ctt-bar');
    const count     = document.getElementById('ctt-count');
    const fileWarn  = document.getElementById('ctt-file-warn');
    const limitWarn = document.getElementById('ctt-limit-warn');

    bar.style.width = (pct * 100) + '%';
    bar.className   = pct >= CONFIG.dangerAt ? 'danger' : pct >= CONFIG.warnAt ? 'warn' : 'ok';

    const display   = total >= 1000 ? (total / 1000).toFixed(1) + 'k' : total;
    const imgNote   = imageCount > 0 ? ` +${imageCount}img` : '';
    count.textContent = `~${display}${imgNote}`;

    const showFileWarn = hasFiles || imageCount > 0;
    fileWarn.className  = showFileWarn ? 'ctt-banner ctt-yellow' : 'ctt-hidden';
    limitWarn.className = pct >= CONFIG.warnAt ? 'ctt-banner ctt-red' : 'ctt-hidden';
  }

  // ── Export modal ──────────────────────────────────────────────────────────────

  function openExportModal() {
    document.getElementById('ctt-modal')?.remove();

    const prompt = generateHandoffPrompt(getStructuredMessages());
    const modal  = document.createElement('div');
    modal.id = 'ctt-modal';
    modal.innerHTML = `
      <div id="ctt-modal-inner">
        <div id="ctt-modal-header">
          <strong>Handoff Summary</strong>
          <button id="ctt-modal-close">✕</button>
        </div>
        <p id="ctt-modal-hint">Paste this into a new chat to continue with context:</p>
        <textarea id="ctt-summary-text" readonly>${prompt.replace(/</g, '&lt;')}</textarea>
        <button id="ctt-copy-btn">Copy to Clipboard</button>
      </div>
    `;
    document.body.appendChild(modal);

    document.getElementById('ctt-modal-close').addEventListener('click', () => modal.remove());
    modal.addEventListener('click', e => { if (e.target === modal) modal.remove(); });

    document.getElementById('ctt-copy-btn').addEventListener('click', () => {
      const raw = document.getElementById('ctt-summary-text').value;
      navigator.clipboard.writeText(raw).then(() => {
        const btn = document.getElementById('ctt-copy-btn');
        btn.textContent = 'Copied!';
        setTimeout(() => { btn.textContent = 'Copy to Clipboard'; }, 2000);
      }).catch(() => {
        // Fallback for environments where clipboard API is blocked
        document.getElementById('ctt-summary-text').select();
        document.execCommand('copy');
      });
    });
  }

  // ── Main loop ─────────────────────────────────────────────────────────────────

  function tick() {
    const text       = getConversationText();
    const imageCount = getImageCount();
    const hasFiles   = hasDocumentAttachments();
    updateWidget(estimateTokens(text), imageCount, hasFiles);
  }

  function init() {
    if (document.getElementById('ctt-widget')) return;
    createWidget();

    // Retry tick a few times after load — React may not have rendered yet
    [1000, 2500, 5000].forEach(delay => setTimeout(tick, delay));

    // Debounce timer so rapid DOM changes only trigger one tick
    let debounceTimer = null;

    new MutationObserver(mutations => {
      // Ignore mutations that originated inside our own widget or modal
      const fromWidget = mutations.every(m =>
        document.getElementById('ctt-widget')?.contains(m.target) ||
        document.getElementById('ctt-modal')?.contains(m.target)
      );
      if (fromWidget) return;

      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(tick, 600);
    }).observe(document.body, { childList: true, subtree: true });

    // Fallback poll
    setInterval(tick, CONFIG.pollInterval);

    // Re-scan when user navigates between chats (React SPA — URL changes without page reload)
    let lastUrl = location.href;
    setInterval(() => {
      if (location.href !== lastUrl) {
        lastUrl = location.href;
        // Give the new chat time to render before scanning
        setTimeout(tick, 1500);
        setTimeout(tick, 3500);
      }
    }, 800);
  }

  setTimeout(init, 800);
})();
