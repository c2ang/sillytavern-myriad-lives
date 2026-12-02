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
 * Load external HTML template
 */
async function loadHtmlTemplate() {
  const extensionPath = `scripts/extensions/third-party/${MODULE_NAME}`;
  try {
    const res = await fetch(`${extensionPath}/ui/panel.html`);
    if (res.ok) {
      return await res.text();
    }
  } catch (e) {
    console.warn('[MyriadLives] Fetch relative template failed, falling back:', e);
  }
  return null;
}

/**
 * Inject Stylesheet
 */
function injectStyles() {
  const extensionPath = `scripts/extensions/third-party/${MODULE_NAME}`;
  const linkId = 'myriad-lives-css';
  if (!document.getElementById(linkId)) {
    const link = document.createElement('link');
    link.id = linkId;
    link.rel = 'stylesheet';
    link.type = 'text/css';
    link.href = `${extensionPath}/ui/style.css`;
    document.head.appendChild(link);
  }
}

/**
 * Main Extension Initialization
 */
jQuery(async () => {
  console.log('[MyriadLives] Initializing extension...');

  try {
    // 1. Initialize Storage & Engine
    await storage.init();
    engine = new GenerationEngine({ storage });
    uiController = new UIController(engine);

    // 2. Inject CSS
    injectStyles();

    // 3. Load UI Template & Mount into Extensions Drawer
    const templateHtml = await loadHtmlTemplate();
    const container = document.createElement('div');
    container.id = 'myriad-lives-container';

    if (templateHtml) {
      container.innerHTML = templateHtml;
    } else {
      // Fallback container if fetch path differs
      container.innerHTML = `<div id="myriad-lives-drawer" class="ml-container" style="padding: 16px; color: #fff;">
        <h3>🌸 万象众生 (Myriad Lives)</h3>
        <p>插件已加载，请确保模板文件位于 ui/panel.html</p>
      </div>`;
    }

    // Mount to SillyTavern Extensions Settings container
    const extensionSettings = document.getElementById('extensions_settings');
    if (extensionSettings) {
      extensionSettings.appendChild(container);
    } else {
      // Fallback: append to body as floating drawer
      document.body.appendChild(container);
    }

    // Initialize UI Controller
    await uiController.init(container);

    // Add Trigger button to Extensions drawer or navbar
    addTriggerButton(container);

    // 4. Register Event Listeners
    registerEventListeners();

    console.log('[MyriadLives] Extension initialized successfully!');
  } catch (err) {
    console.error('[MyriadLives] Initialization error:', err);
  }
});

/**
 * Add a quick access button in SillyTavern UI
 */
function addTriggerButton(panelContainer) {
  // Try adding button to top bar or extensions menu
  const topBar = document.getElementById('top-bar') || document.querySelector('.drawer-content');
  if (topBar && !document.getElementById('myriad-lives-nav-btn')) {
    const btn = document.createElement('div');
    btn.id = 'myriad-lives-nav-btn';
    btn.className = 'menu_button';
    btn.title = '万象众生 (NPC与世界观生成生态)';
    btn.innerHTML = '<span style="font-size: 1.1rem;">🌸</span>';
    btn.style.cursor = 'pointer';
    btn.style.display = 'inline-flex';
    btn.style.alignItems = 'center';
    btn.style.justifyContent = 'center';

    btn.addEventListener('click', () => {
      if (panelContainer.style.display === 'none') {
        panelContainer.style.display = 'block';
        panelContainer.scrollIntoView({ behavior: 'smooth' });
        uiController.refresh();
      } else {
        panelContainer.style.display = 'none';
      }
    });

    topBar.appendChild(btn);
  }

  // Bind panel close button
  panelContainer.querySelector('#ml-btn-close')?.addEventListener('click', () => {
    panelContainer.style.display = 'none';
  });
}

/**
 * Register SillyTavern Events
 */
function registerEventListeners() {
  if (typeof eventSource === 'undefined') {
    console.warn('[MyriadLives] eventSource not found. Running in standalone mode.');
    return;
  }

  // 1. Chat Changed: switch world context
  if (typeof event_types !== 'undefined' && event_types.CHAT_CHANGED) {
    eventSource.on(event_types.CHAT_CHANGED, async () => {
      console.log('[MyriadLives] Chat changed, refreshing context...');
      messageTurnCount = 0;
      await uiController.refresh();
    });
  }

  // 2. Character Message Rendered: track turn evolution
  if (typeof event_types !== 'undefined' && event_types.CHARACTER_MESSAGE_RENDERED) {
    eventSource.on(event_types.CHARACTER_MESSAGE_RENDERED, async () => {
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
  if (typeof event_types !== 'undefined' && event_types.GENERATE_BEFORE_COMBINE_PROMPTS) {
    eventSource.on(event_types.GENERATE_BEFORE_COMBINE_PROMPTS, async (data) => {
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
