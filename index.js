/**
 * Myriad Lives (万象众生) - SillyTavern Extension Entry Point
 * @author c2ang
 * @version 1.0.0
 */

import { storage } from './src/storage.js';
import { GenerationEngine } from './src/engine.js';
import { UIController } from './ui/ui.js';

const MODULE_NAME = 'myriad_lives';
let engine = null;
let uiController = null;
let messageTurnCount = 0;

/**
 * Resolve extension asset URL dynamically using import.meta.url
 */
function getAssetUrl(relativePath) {
  try {
    return new URL(relativePath, import.meta.url).href;
  } catch (e) {
    return `scripts/extensions/third-party/${MODULE_NAME}/${relativePath}`;
  }
}

/**
 * Load external HTML template
 */
async function loadHtmlTemplate() {
  try {
    const res = await fetch(getAssetUrl('./ui/panel.html'));
    if (res.ok) {
      return await res.text();
    }
  } catch (e) {
    console.warn('[MyriadLives] Fetch template failed:', e);
  }
  return null;
}

/**
 * Inject Stylesheet
 */
function injectStyles() {
  const linkId = 'myriad-lives-css';
  if (!document.getElementById(linkId)) {
    const link = document.createElement('link');
    link.id = linkId;
    link.rel = 'stylesheet';
    link.type = 'text/css';
    link.href = getAssetUrl('./ui/style.css');
    document.head.appendChild(link);
  }
}

/**
 * Main Extension Initialization (Native DOM, no jQuery required for TauriTavern compatibility)
 */
async function initExtension() {
  if (document.getElementById('myriad-lives-floating-ball')) return;
  console.log('[MyriadLives] Initializing extension...');

  try {
    // 1. Initialize Storage & Engine
    await storage.init();
    engine = new GenerationEngine({ storage });
    uiController = new UIController(engine);

    // 2. Inject CSS
    injectStyles();

    // 3. Load UI Template & Mount as Floating Modal
    const templateHtml = await loadHtmlTemplate();
    const container = document.createElement('div');
    container.id = 'myriad-lives-container';
    container.style.display = 'none';

    if (templateHtml) {
      container.innerHTML = templateHtml;
    } else {
      // Fallback container if fetch path differs
      container.innerHTML = `<div id="myriad-lives-drawer" class="ml-container" style="padding: 16px; color: #fff;">
        <h3>🌸 万象众生 (Myriad Lives)</h3>
        <p>插件已加载，请确保模板文件位于 ui/panel.html</p>
      </div>`;
    }

    document.body.appendChild(container);

    // Initialize UI Controller
    await uiController.init(container);

    // Add Draggable Floating Ball & Extensions Settings shortcut
    addFloatingBall(container);
    addExtensionSettingsShortcut(container);

    // 4. Register Event Listeners
    registerEventListeners();

    console.log('[MyriadLives] Extension initialized successfully!');
  } catch (err) {
    console.error('[MyriadLives] Initialization error:', err);
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    initExtension();
  });
} else {
  initExtension();
}

/**
 * Toggle panel visibility
 */
function togglePanel(panelContainer) {
  if (panelContainer.style.display === 'none' || !panelContainer.style.display) {
    panelContainer.style.display = 'block';
    uiController.refresh();
  } else {
    panelContainer.style.display = 'none';
  }
}

/**
 * Add a draggable floating ball in SillyTavern UI
 */
function addFloatingBall(panelContainer) {
  if (document.getElementById('myriad-lives-floating-ball')) return;

  const ball = document.createElement('div');
  ball.id = 'myriad-lives-floating-ball';
  ball.title = '万象众生 (点击打开 / 长按拖拽)';
  ball.innerHTML = '🌸';

  // Restore saved position
  try {
    const savedPos = localStorage.getItem('MYRIAD_LIVES_BALL_POS');
    if (savedPos) {
      const { right, bottom } = JSON.parse(savedPos);
      if (typeof right === 'number' && typeof bottom === 'number') {
        ball.style.right = `${Math.max(8, Math.min(window.innerWidth - 56, right))}px`;
        ball.style.bottom = `${Math.max(8, Math.min(window.innerHeight - 56, bottom))}px`;
      }
    }
  } catch (e) { /* ignore */ }

  let isDragging = false;
  let hasMoved = false;
  let startX = 0;
  let startY = 0;
  let startRight = 0;
  let startBottom = 0;

  const onPointerDown = (e) => {
    isDragging = true;
    hasMoved = false;
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    startX = clientX;
    startY = clientY;
    const rect = ball.getBoundingClientRect();
    startRight = window.innerWidth - rect.right;
    startBottom = window.innerHeight - rect.bottom;
    ball.style.transition = 'none';
  };

  const onPointerMove = (e) => {
    if (!isDragging) return;
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    const dx = clientX - startX;
    const dy = clientY - startY;

    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
      hasMoved = true;
    }

    if (hasMoved) {
      const newRight = Math.max(8, Math.min(window.innerWidth - 56, startRight - dx));
      const newBottom = Math.max(8, Math.min(window.innerHeight - 56, startBottom - dy));
      ball.style.right = `${newRight}px`;
      ball.style.bottom = `${newBottom}px`;
    }
  };

  const onPointerUp = () => {
    if (!isDragging) return;
    isDragging = false;
    ball.style.transition = 'transform 0.15s ease, box-shadow 0.15s ease';

    if (hasMoved) {
      try {
        const rect = ball.getBoundingClientRect();
        localStorage.setItem('MYRIAD_LIVES_BALL_POS', JSON.stringify({
          right: window.innerWidth - rect.right,
          bottom: window.innerHeight - rect.bottom,
        }));
      } catch (e) { /* ignore */ }
    } else {
      togglePanel(panelContainer);
    }
  };

  ball.addEventListener('mousedown', onPointerDown);
  window.addEventListener('mousemove', onPointerMove);
  window.addEventListener('mouseup', onPointerUp);

  ball.addEventListener('touchstart', onPointerDown, { passive: true });
  window.addEventListener('touchmove', onPointerMove, { passive: true });
  window.addEventListener('touchend', onPointerUp);

  document.body.appendChild(ball);

  // Bind panel close button
  panelContainer.querySelector('#ml-btn-close')?.addEventListener('click', () => {
    panelContainer.style.display = 'none';
  });
}

/**
 * Add shortcut inside SillyTavern Extensions Settings drawer
 */
function addExtensionSettingsShortcut(panelContainer) {
  const extensionSettings = document.getElementById('extensions_settings');
  if (!extensionSettings || document.getElementById('myriad-lives-settings-shortcut')) return;

  const wrapper = document.createElement('div');
  wrapper.id = 'myriad-lives-settings-shortcut';
  wrapper.className = 'inline-drawer';
  wrapper.innerHTML = `
    <div class="inline-drawer-toggle inline-drawer-header">
      <b>🌸 万象众生 (Myriad Lives)</b>
      <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
    </div>
    <div class="inline-drawer-content" style="padding: 10px;">
      <button id="ml-open-from-settings" class="menu_button" style="width: 100%;">
        打开万象众生控制面板
      </button>
    </div>
  `;
  extensionSettings.appendChild(wrapper);
  wrapper.querySelector('#ml-open-from-settings')?.addEventListener('click', () => {
    togglePanel(panelContainer);
  });
}

/**
 * Register SillyTavern Events
 */
function registerEventListeners() {
  const stCtx = (typeof SillyTavern !== 'undefined' && SillyTavern.getContext) ? SillyTavern.getContext() : null;
  const evSource = (typeof eventSource !== 'undefined' ? eventSource : null) || stCtx?.eventSource;
  const evTypes = (typeof event_types !== 'undefined' ? event_types : null) || stCtx?.event_types;

  if (!evSource) {
    console.warn('[MyriadLives] eventSource not found. Running in standalone mode.');
    return;
  }

  // 1. Chat Changed: switch world context
  if (evTypes && evTypes.CHAT_CHANGED) {
    evSource.on(evTypes.CHAT_CHANGED, async () => {
      console.log('[MyriadLives] Chat changed, refreshing context...');
      messageTurnCount = 0;
      await uiController.refresh();
    });
  }

  // 2. Character Message Rendered: track turn evolution
  if (evTypes && evTypes.CHARACTER_MESSAGE_RENDERED) {
    evSource.on(evTypes.CHARACTER_MESSAGE_RENDERED, async () => {
      messageTurnCount++;
      const interval = await storage.getSetting('turnInterval', 3);
      if (interval > 0 && messageTurnCount >= interval) {
        messageTurnCount = 0;
        console.log('[MyriadLives] Auto evaluating dialogue turn evolution...');
        try {
          if (uiController.currentWorld) {
            const ctx = SillyTavern.getContext();
            const recent = (ctx.chat || []).slice(-6).map(m => `${m.name}: ${m.mes}`).join('\n');
            await engine.processTurnEvolution(uiController.currentWorld.worldId, recent, ctx.name1 || '用户');
            await uiController.refresh();
          }
        } catch (e) {
          console.warn('[MyriadLives] Auto evolution turn check error:', e);
        }
      }
    });
  }

  // 3. Prompt Generation Hook: inject active characters context
  if (evTypes && evTypes.GENERATE_BEFORE_COMBINE_PROMPTS) {
    evSource.on(evTypes.GENERATE_BEFORE_COMBINE_PROMPTS, async (data) => {
      try {
        const enableInject = await storage.getSetting('enableInjection', true);
        if (!enableInject || !uiController.currentWorld) return;

        const injection = await engine.buildContextInjection(uiController.currentWorld.worldId);
        if (injection && data) {
          // In SillyTavern prompt combination hook
          if (Array.isArray(data.prompts)) {
            data.prompts.push(injection);
          } else if (typeof data === 'string') {
            data += `\n${injection}`;
          }
        }
      } catch (err) {
        console.warn('[MyriadLives] Prompt injection error:', err);
      }
    });
  }
}
