/**
 * Myriad Lives (万象众生) - UI Controller
 * Manages drawer panels, tabs, modals, 3-stage generation wizard, and interactive controls.
 */

import { storage } from '../src/storage.js';
import { GenerationEngine } from '../src/engine.js';
import { DiversityAnalyzer } from '../src/diversity.js';
import {
  PRESET_UNIVERSAL_ITEMS,
  PRESET_NSFW_ITEMS,
  PRESET_LIGHTWEIGHT_ITEMS,
  getDefaultJailbreakConfig,
  cloneItems,
} from '../src/jailbreak.js';

export class UIController {
  constructor(engine) {
    this.engine = engine || new GenerationEngine();
    this.storage = this.engine.storage;
    this.currentWorld = null;
    this.currentNPCs = [];
    this.selectedNPCId = null;
    this.jailbreakConfig = getDefaultJailbreakConfig();
    this.isInitialized = false;
  }

  async init(containerEl) {
    this.container = containerEl;
    this.bindEvents();
    await this.loadJailbreakSettings();
    await this.refresh();
    this.isInitialized = true;
  }

  bindEvents() {
    // Tab switching
    const tabBtns = this.container.querySelectorAll('.ml-tab-btn');
    tabBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        tabBtns.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        const targetTab = btn.getAttribute('data-tab');

        const sections = this.container.querySelectorAll('.ml-section');
        sections.forEach(s => s.classList.remove('active'));
        const activeSection = this.container.querySelector(`#ml-tab-${targetTab}`);
        if (activeSection) activeSection.classList.add('active');
      });
    });

    // Refresh button
    this.container.querySelector('#ml-btn-refresh')?.addEventListener('click', () => this.refresh());

    // Extract World button
    this.container.querySelector('#ml-btn-extract-world')?.addEventListener('click', () => this.handleExtractWorld());

    // NPC Wizard button
    this.container.querySelector('#ml-btn-sync-appeared-npcs')?.addEventListener('click', () => this.handleSyncAppearedNPCs());
    this.container.querySelector('#ml-btn-generate-wizard')?.addEventListener('click', () => this.openNPCWizard());

    // NPC Filter status
    this.container.querySelector('#ml-npc-filter-status')?.addEventListener('change', () => this.renderNPCCards());

    // Relationship select NPC
    this.container.querySelector('#ml-rel-select-npc')?.addEventListener('change', (e) => {
      this.selectedNPCId = e.target.value;
      this.renderRelationshipView();
    });

    // Save Relationship Manual Adjustments
    this.container.querySelector('#ml-btn-save-rel')?.addEventListener('click', () => this.saveRelationshipAdjustments());

    // Evaluate turn
    this.container.querySelector('#ml-btn-eval-turn')?.addEventListener('click', () => this.handleEvaluateTurn());

    // Export & Import
    this.container.querySelector('#ml-btn-export-data')?.addEventListener('click', () => this.handleExportData());
    this.container.querySelector('#ml-input-import-data')?.addEventListener('change', (e) => this.handleImportData(e));

    // Jailbreak Settings Controls
    this.container.querySelector('#ml-jb-preset')?.addEventListener('change', (e) => this.handleJailbreakPresetChange(e.target.value));
    this.container.querySelector('#ml-btn-jb-add-item')?.addEventListener('click', () => this.handleAddJailbreakItem());
    this.container.querySelector('#ml-btn-jb-reset')?.addEventListener('click', () => this.handleResetJailbreak());
    this.container.querySelector('#ml-btn-jb-save')?.addEventListener('click', () => this.handleSaveJailbreak());
  }

  async refresh() {
    try {
      // Determine current character / world from SillyTavern context if available
      let charName = null;
      let worldbookNames = [];
      if (typeof SillyTavern !== 'undefined' && SillyTavern.getContext) {
        const ctx = SillyTavern.getContext();
        const char = ctx.characters?.[ctx.characterId];
        if (char) charName = char.name;
        // Optionally fetch active worldbooks if available in context
      }

      this.currentWorld = null;

      if (charName) {
        this.currentWorld = await this.storage.getWorldByCharacter(charName);
      }
      
      // If no world is strictly bound to this character, do NOT auto-load the first world
      // This prevents Worlds from "bleeding" across different characters.
      // Instead, we leave currentWorld as null, prompting the user to extract one.

      if (this.currentWorld) {
        this.currentNPCs = await this.storage.getNPCsByWorld(this.currentWorld.worldId);
      } else {
        this.currentNPCs = [];
      }

      this.renderWorldView();
      this.renderNPCCards();
      this.renderRelationshipView();
      this.renderEventsTimeline();
    } catch (e) {
      console.error('[MyriadLives UI] refresh error:', e);
    }
  }

  // --- World View Rendering ---
  renderWorldView() {
    const titleEl = this.container.querySelector('#ml-world-title');
    const sumEl = this.container.querySelector('#ml-world-summary');
    const factsListEl = this.container.querySelector('#ml-facts-list');
    const sectionsGridEl = this.container.querySelector('#ml-world-sections-grid');

    if (!this.currentWorld) {
      titleEl.textContent = '未绑定世界观';
      sumEl.textContent = '请点击右侧按钮，从当前酒馆角色卡或对话提取世界观设定。';
      factsListEl.innerHTML = '<div style="color: #888; text-align: center; padding: 20px;">暂无世界事实数据</div>';
      sectionsGridEl.innerHTML = '';
      return;
    }

    titleEl.textContent = `🌍 ${this.currentWorld.overview.title || '世界观档案'}`;
    sumEl.textContent = this.currentWorld.overview.summary || '暂无概述';

    // Facts list
    if (this.currentWorld.facts && this.currentWorld.facts.length > 0) {
      factsListEl.innerHTML = this.currentWorld.facts.map((f, i) => {
        const confBadge = f.confidence === 'confirmed' ? 'ml-tag-green' : (f.confidence === 'inferred' ? 'ml-tag-blue' : 'ml-tag-yellow');
        const confText = f.confidence === 'confirmed' ? '已确认' : (f.confidence === 'inferred' ? '推断' : '存疑');
        return `
          <div style="display: flex; align-items: center; justify-content: space-between; padding: 6px 0; border-bottom: 1px solid rgba(255,255,255,0.05);">
            <div style="display: flex; align-items: center; gap: 8px;">
              <span class="ml-tag ${confBadge}">${confText}</span>
              <span style="font-size: 0.85rem; color: #ddd;">${this.escapeHtml(f.content)}</span>
            </div>
            <span style="font-size: 0.75rem; color: #777;">#${f.category || 'general'}</span>
          </div>
        `;
      }).join('');
    } else {
      factsListEl.innerHTML = '<div style="color: #888; text-align: center; padding: 20px;">暂无事实记录</div>';
    }

    // Sections
    const sec = this.currentWorld.sections || {};
    const sectionNames = {
      society: '社会阶层制度',
      species: '主要种族分布',
      factions: '派系组织公会',
      powerSystems: '超自然/科技力量',
      geography: '地理环境风貌',
      culture: '信仰与核心习俗',
      lawsAndTaboos: '铁律与核心禁忌',
    };

    sectionsGridEl.innerHTML = Object.entries(sectionNames).map(([key, label]) => {
      const items = sec[key] || [];
      return `
        <div style="background: rgba(0,0,0,0.2); padding: 8px; border-radius: 6px;">
          <div style="font-weight: 600; color: #ff8cb6; margin-bottom: 4px;">${label}</div>
          <div style="color: #bbb; line-height: 1.4;">${items.length > 0 ? items.map(it => `• ${this.escapeHtml(it)}`).join('<br>') : '<span style="color:#666">待补充</span>'}</div>
        </div>
      `;
    }).join('');
  }

  // --- NPC Cards Rendering ---
  renderNPCCards() {
    const container = this.container.querySelector('#ml-npc-cards-container');
    const filter = this.container.querySelector('#ml-npc-filter-status')?.value || 'all';

    let list = this.currentNPCs || [];
    if (filter !== 'all') {
      list = list.filter(n => n.status === filter);
    }

    if (list.length === 0) {
      container.innerHTML = `
        <div style="grid-column: 1 / -1; text-align: center; padding: 40px; color: #888;">
          当前世界暂无女性 NPC。<br>点击上方 <b>“创造新女性NPC (向导)”</b> 开启三阶段因果生成。
        </div>
      `;
      return;
    }

    container.innerHTML = list.map(npc => {
      const traits = npc.personality?.traits || [];
      const statusClass = npc.status === 'ready' ? 'ml-status-ready' : (npc.status === 'introduced' ? 'ml-status-introduced' : 'ml-status-archived');
      const statusLabel = npc.status === 'ready' ? '待出场' : (npc.status === 'introduced' ? '已登场' : '已归档');
      const ageVal = npc.identity?.age?.value ? `${npc.identity.age.value}岁` : '成年';

      return `
        <div class="ml-npc-card" data-npcid="${npc.npcId}">
          <div class="ml-npc-card-header">
            <div>
              <span class="ml-npc-card-name">${this.escapeHtml(npc.identity.name)}</span>
              <span class="ml-tag ml-tag-pink" style="margin-left: 6px;">♀ 女性 · ${ageVal}</span>
            </div>
            <span class="ml-npc-status-badge ${statusClass}">${statusLabel}</span>
          </div>

          <div style="font-size: 0.82rem; color: #8cd0ff;">
            <i class="fa-solid fa-briefcase"></i> ${this.escapeHtml(npc.identity.occupation || '未知职业')} | ${this.escapeHtml(npc.identity.species || '人类')}
          </div>

          <div class="ml-npc-brief">
            ${this.escapeHtml(npc.appearance?.summary || '无外貌描述')}
          </div>

          <div>
            ${traits.map(t => `<span class="ml-tag ml-tag-yellow">${this.escapeHtml(t)}</span>`).join('')}
          </div>

          <div style="font-size: 0.8rem; color: #ff8c8c; background: rgba(255, 60, 60, 0.1); padding: 4px 6px; border-radius: 4px;">
            <b>底线拒绝:</b> ${this.escapeHtml(npc.desiresAndBoundaries?.boundaries?.refused?.join(' / ') || '未知')}
          </div>

          <div style="margin-top: auto; display: flex; gap: 6px; justify-content: flex-end; align-items: center; padding-top: 8px; border-top: 1px solid rgba(255,255,255,0.06);">
            <button class="ml-btn ml-btn-secondary ml-btn-sm btn-view-npc" data-id="${npc.npcId}">
              <i class="fa-solid fa-eye"></i> 档案
            </button>
            <select class="ml-select ml-npc-status-select" data-id="${npc.npcId}" style="width: auto; padding: 3px 6px; font-size: 0.78rem;" title="切换角色状态">
              <option value="ready" ${npc.status === 'ready' ? 'selected' : ''}>待出场</option>
              <option value="introduced" ${npc.status === 'introduced' ? 'selected' : ''}>已登场</option>
              <option value="archived" ${npc.status === 'archived' ? 'selected' : ''}>已归档</option>
            </select>
            <button class="ml-btn ml-btn-danger ml-btn-sm btn-delete-npc" data-id="${npc.npcId}">
              <i class="fa-solid fa-trash"></i>
            </button>
          </div>
        </div>
      `;
    }).join('');

    // Bind card actions
    container.querySelectorAll('.btn-view-npc').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const id = e.currentTarget.getAttribute('data-id');
        this.openNPCDetailModal(id);
      });
    });

    container.querySelectorAll('.ml-npc-status-select').forEach(sel => {
      sel.addEventListener('change', async (e) => {
        const id = e.currentTarget.getAttribute('data-id');
        const newStatus = e.currentTarget.value;
        const npc = this.currentNPCs.find(n => n.npcId === id);
        if (npc && npc.status !== newStatus) {
          npc.status = newStatus;
          await this.storage.saveNPC(npc);
          this.showToast(`已将 [${npc.identity.name}] 状态切换为：${newStatus === 'ready' ? '待出场' : (newStatus === 'introduced' ? '已登场' : '已归档')}`);
          await this.refresh();
        }
      });
    });

    container.querySelectorAll('.btn-delete-npc').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        const id = e.currentTarget.getAttribute('data-id');
        if (confirm('确认删除该角色档案吗？')) {
          await this.storage.deleteNPC(id);
          await this.refresh();
        }
      });
    });
  }

  // --- Relationship View Rendering ---
  async renderRelationshipView() {
    const selectEl = this.container.querySelector('#ml-rel-select-npc');
    const slidersEl = this.container.querySelector('#ml-rel-sliders-container');
    const labelEl = this.container.querySelector('#ml-rel-current-label');
    const historyListEl = this.container.querySelector('#ml-rel-history-list');

    // Populate dropdown
    const prevSelected = this.selectedNPCId;
    selectEl.innerHTML = this.currentNPCs.map(n => `
      <option value="${n.npcId}" ${n.npcId === prevSelected ? 'selected' : ''}>
        ${this.escapeHtml(n.identity.name)} (${this.escapeHtml(n.identity.occupation)})
      </option>
    `).join('');

    if (this.currentNPCs.length === 0) {
      slidersEl.innerHTML = '<div style="color: #888; text-align: center; padding: 20px;">暂无可查看人物</div>';
      labelEl.textContent = '无';
      historyListEl.innerHTML = '';
      return;
    }

    if (!this.selectedNPCId || !this.currentNPCs.some(n => n.npcId === this.selectedNPCId)) {
      this.selectedNPCId = this.currentNPCs[0].npcId;
      selectEl.value = this.selectedNPCId;
    }

    const rel = await this.storage.getRelationshipBetween(this.selectedNPCId, 'user_main');
    if (!rel) {
      slidersEl.innerHTML = '<div style="color: #888; text-align: center; padding: 20px;">尚未与主角建立关系档案</div>';
      labelEl.textContent = '初相识';
      historyListEl.innerHTML = '';
      return;
    }

    labelEl.textContent = rel.relationshipLabel || '普通';

    const dimMeta = [
      { key: 'affection', label: '好感度', desc: '情感亲近意愿' },
      { key: 'trust', label: '信任度', desc: '愿意交付后背与脆弱' },
      { key: 'respect', label: '尊重度', desc: '对其能力与品格的认可' },
      { key: 'wariness', label: '戒备心', desc: '心理防线与警惕' },
      { key: 'security', label: '安全感', desc: '相处时的安宁与无压力感' },
      { key: 'emotionalDependence', label: '情感依恋', desc: '心理对主角的依赖度' },
      { key: 'possessiveness', label: '占有欲', desc: '排他渴求' },
      { key: 'intimacyWillingness', label: '亲密意愿', desc: '独立于好感的身心亲密接纳度' },
      { key: 'exclusivity', label: '排他性', desc: '唯一排他承诺期望' },
    ];

    slidersEl.innerHTML = dimMeta.map(d => {
      const val = rel.dimensions[d.key] ?? 50;
      return `
        <div class="ml-dim-row">
          <div class="ml-dim-label" title="${d.desc}">${d.label}</div>
          <div class="ml-dim-bar-wrap">
            <div class="ml-dim-bar" id="bar-${d.key}" style="width: ${val}%;"></div>
          </div>
          <input type="range" class="ml-dim-slider" data-dim="${d.key}" min="0" max="100" value="${val}" style="width: 100px;" />
          <div class="ml-dim-val" id="val-${d.key}">${val}</div>
        </div>
      `;
    }).join('');

    // Bind slider input
    slidersEl.querySelectorAll('.ml-dim-slider').forEach(sl => {
      sl.addEventListener('input', (e) => {
        const dim = e.target.getAttribute('data-dim');
        const v = e.target.value;
        const valSpan = slidersEl.querySelector(`#val-${dim}`);
        const barDiv = slidersEl.querySelector(`#bar-${dim}`);
        if (valSpan) valSpan.textContent = v;
        if (barDiv) barDiv.style.width = `${v}%`;
      });
    });

    // History
    if (rel.history && rel.history.length > 0) {
      historyListEl.innerHTML = rel.history.slice(-10).reverse().map(h => `
        <div style="padding: 4px 0; border-bottom: 1px solid rgba(255,255,255,0.04);">
          <span style="color: #ff8cb6;">[${new Date(h.timestamp).toLocaleTimeString()}]</span>
          <span>${this.escapeHtml(h.reason)}</span>
        </div>
      `).join('');
    } else {
      historyListEl.innerHTML = '<div style="color: #666;">暂无关系变动记录</div>';
    }
  }

  async saveRelationshipAdjustments() {
    if (!this.selectedNPCId) return;
    const rel = await this.storage.getRelationshipBetween(this.selectedNPCId, 'user_main');
    if (!rel) return;

    const sliders = this.container.querySelectorAll('#ml-rel-sliders-container .ml-dim-slider');
    sliders.forEach(sl => {
      const dim = sl.getAttribute('data-dim');
      const val = parseInt(sl.value, 10);
      if (!isNaN(val) && rel.dimensions[dim] !== undefined) {
        rel.dimensions[dim] = val;
      }
    });

    rel.history.push({
      timestamp: new Date().toISOString(),
      reason: '用户手动调整心理维度',
      dimensionChanges: { ...rel.dimensions },
    });

    await this.storage.saveRelationship(rel);
    this.showToast('关系维度调整已保存');
    await this.renderRelationshipView();
  }

  // --- Events Timeline Rendering ---
  async renderEventsTimeline() {
    const listEl = this.container.querySelector('#ml-events-timeline');
    if (!this.currentWorld) {
      listEl.innerHTML = '<div style="color: #888; text-align: center; padding: 20px;">请先绑定世界观</div>';
      return;
    }

    const events = await this.storage.getEventsByWorld(this.currentWorld.worldId, 20);
    if (events.length === 0) {
      listEl.innerHTML = '<div style="color: #888; text-align: center; padding: 20px;">暂无剧情事件记录。对话进行后将在此展示关键发展。</div>';
      return;
    }

    listEl.innerHTML = events.map(ev => `
      <div class="ml-card" style="margin-bottom: 8px;">
        <div style="display: flex; justify-content: space-between; font-size: 0.82rem; color: #ff8cb6; margin-bottom: 4px;">
          <span><b>${this.escapeHtml(ev.title)}</b> (${ev.eventType})</span>
          <span>${new Date(ev.timestamp).toLocaleString()}</span>
        </div>
        <div style="font-size: 0.85rem; color: #ccc;">${this.escapeHtml(ev.description)}</div>
      </div>
    `).join('');
  }

  // --- Actions ---
  async handleExtractWorld() {
    let char = null;
    let chat = '';
    if (typeof SillyTavern !== 'undefined' && SillyTavern.getContext) {
      const ctx = SillyTavern.getContext();
      char = ctx.characters?.[ctx.characterId];
      if (ctx.chat && Array.isArray(ctx.chat)) {
        chat = ctx.chat.slice(-6).map(m => `${m.name}: ${m.mes}`).join('\n');
      }
    }

    const btn = this.container.querySelector('#ml-btn-extract-world');
    const oldText = btn.innerHTML;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> 正在深度提取世界观...';
    btn.disabled = true;

    try {
      this.currentWorld = await this.engine.extractWorldProfile({
        characterName: char?.name || '主角色',
        description: char?.description || '',
        personality: char?.personality || '',
        scenario: char?.scenario || '',
        worldbookContent: '',
        chatContext: chat,
      });

      const npcCount = this.currentWorld?._extractedNPCsCount || 0;
      this.showToast(npcCount > 0 ? `世界观提取成功，并自动收录 ${npcCount} 位已出场女性！` : '世界观档案已成功提取与构建！');
      await this.refresh();
    } catch (e) {
      console.error(e);
      alert('世界观提取失败: ' + e.message);
    } finally {
      btn.innerHTML = oldText;
      btn.disabled = false;
    }
  }

  async handleSyncAppearedNPCs() {
    if (!this.currentWorld) {
      alert('请先在【世界观】页面提取或建立一个世界观档案');
      return;
    }

    let char = null;
    let chat = '';
    if (typeof SillyTavern !== 'undefined' && SillyTavern.getContext) {
      const ctx = SillyTavern.getContext();
      char = ctx.characters?.[ctx.characterId];
      if (ctx.chat && Array.isArray(ctx.chat)) {
        chat = ctx.chat.slice(-15).map(m => `${m.name}: ${m.mes}`).join('\n');
      }
    }

    const btn = this.container.querySelector('#ml-btn-sync-appeared-npcs');
    const oldText = btn.innerHTML;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> 正在扫描同步...';
    btn.disabled = true;

    try {
      const res = await this.engine.syncAppearedFemaleNPCs(this.currentWorld.worldId, {
        characterName: char?.name || '主角色',
        description: char?.description || '',
        personality: char?.personality || '',
        scenario: char?.scenario || '',
        chatContext: chat,
      });

      if (res.added.length > 0) {
        this.showToast(`成功同步收录 ${res.added.length} 位已出场女性角色！`);
      } else {
        this.showToast('扫描完成，未发现新的未收录女性角色。');
      }
      await this.refresh();
    } catch (e) {
      console.error(e);
      alert('同步已出场女性失败: ' + e.message);
    } finally {
      btn.innerHTML = oldText;
      btn.disabled = false;
    }
  }

  async handleEvaluateTurn() {
    if (!this.currentWorld) {
      alert('请先创建或提取世界观档案');
      return;
    }

    let chat = '';
    let userName = '用户';
    if (typeof SillyTavern !== 'undefined' && SillyTavern.getContext) {
      const ctx = SillyTavern.getContext();
      userName = ctx.name1 || '用户';
      if (ctx.chat && Array.isArray(ctx.chat)) {
        chat = ctx.chat.slice(-6).map(m => `${m.name}: ${m.mes}`).join('\n');
      }
    }

    if (!chat) {
      chat = `${userName}: 你好，请问这里是哪里？\n艾莲: 这里是旧城区的暗巷，别靠太近。`;
    }

    const btn = this.container.querySelector('#ml-btn-eval-turn');
    const oldText = btn.innerHTML;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> 正在演变...';
    btn.disabled = true;

    try {
      const res = await this.engine.processTurnEvolution(this.currentWorld.worldId, chat, userName);
      if (res) {
        this.showToast(`对话演变完成：记录 ${res.events.length} 个事件，更新 ${res.relationshipUpdates.length} 条关系变动！`);
      } else {
        this.showToast('当前无活跃角色或无关系变动。');
      }
      await this.refresh();
    } catch (e) {
      console.error(e);
      alert('对话演变失败: ' + e.message);
    } finally {
      btn.innerHTML = oldText;
      btn.disabled = false;
    }
  }

  // --- 3-Stage NPC Generation Wizard Modal ---
  openNPCWizard() {
    if (!this.currentWorld) {
      alert('请先创建或提取世界观设定！');
      return;
    }

    const modalRoot = this.container.querySelector('#ml-modal-root');
    modalRoot.innerHTML = `
      <div class="ml-modal-overlay">
        <div class="ml-modal-box">
          <div class="ml-modal-header">
            <h3 style="margin: 0; color: #ff7ebb;">
              <i class="fa-solid fa-wand-magic-sparkles"></i> 创造新女性角色 (三阶段因果向导)
            </h3>
            <button id="ml-modal-close" class="ml-btn ml-btn-secondary ml-btn-sm">✕</button>
          </div>
          <div id="ml-wizard-body" class="ml-modal-body">
            <!-- Stage 1 View -->
            <div id="ml-wizard-step1">
              <div style="font-size: 0.88rem; color: #ccc; margin-bottom: 12px;">
                <b>第一阶段：骨架候选生成</b><br>
                系统将基于当前世界观【${this.escapeHtml(this.currentWorld.overview.title)}】，生成 3 位严格成年女性候选人概念。
              </div>
              <div class="ml-form-group">
                <label class="ml-form-label">特定偏好或要求 (可选):</label>
                <input type="text" id="ml-wizard-req" class="ml-input" placeholder="例如：来自不同阵营、性格坚韧的医师或学者..." />
              </div>
              <button id="ml-wizard-gen-candidates" class="ml-btn ml-btn-primary" style="width: 100%;">
                <i class="fa-solid fa-lightbulb"></i> 生成 3 个差异化概念候选
              </button>
              <div id="ml-candidates-container" style="margin-top: 14px;"></div>
            </div>

            <!-- Stage 2 View (Hidden initially) -->
            <div id="ml-wizard-step2" style="display: none;">
              <div style="font-size: 0.88rem; color: #ccc; margin-bottom: 12px;">
                <b>第二阶段：血肉因果丰满与防同质化校验</b>
              </div>
              <div id="ml-step2-status" style="text-align: center; padding: 20px;">
                <i class="fa-solid fa-spinner fa-spin" style="font-size: 1.5rem; color: #ff7ebb;"></i>
                <div style="margin-top: 8px;">正在为角色推演深层心理因果、行为防御机制与生活痕迹...</div>
              </div>
              <div id="ml-step2-result" style="display: none;"></div>
            </div>

            <!-- Stage 3 View (Hidden initially) -->
            <div id="ml-wizard-step3" style="display: none;">
              <div style="font-size: 0.88rem; color: #ccc; margin-bottom: 12px;">
                <b>第三阶段：人际罗盘与初识记忆初始化</b>
              </div>
              <div id="ml-step3-result"></div>
            </div>
          </div>
          <div class="ml-modal-footer">
            <button id="ml-wizard-cancel" class="ml-btn ml-btn-secondary">取消</button>
            <button id="ml-wizard-next" class="ml-btn ml-btn-primary" style="display: none;">下一步</button>
          </div>
        </div>
      </div>
    `;

    const closeBtn = modalRoot.querySelector('#ml-modal-close');
    const cancelBtn = modalRoot.querySelector('#ml-wizard-cancel');
    const closeWizard = () => { modalRoot.innerHTML = ''; };
    closeBtn.addEventListener('click', closeWizard);
    cancelBtn.addEventListener('click', closeWizard);

    let candidatesList = [];
    let selectedCandidate = null;
    let generatedNPC = null;

    // Step 1: Generate candidates
    const genCandidatesBtn = modalRoot.querySelector('#ml-wizard-gen-candidates');
    genCandidatesBtn.addEventListener('click', async () => {
      const req = modalRoot.querySelector('#ml-wizard-req').value;
      genCandidatesBtn.disabled = true;
      genCandidatesBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> 正在生成差异化候选...';

      try {
        candidatesList = await this.engine.generateCandidates(this.currentWorld.worldId, req);
        const cont = modalRoot.querySelector('#ml-candidates-container');
        cont.innerHTML = candidatesList.map((c, i) => `
          <div class="ml-candidate-card" data-idx="${i}">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px;">
              <span style="font-weight: 600; color: #ff8cb6; font-size: 1.05rem;">${this.escapeHtml(c.name)}</span>
              <span class="ml-tag ml-tag-pink">♀ 女性 · ${c.age?.value || 22}岁 (已成年)</span>
            </div>
            <div style="font-size: 0.85rem; color: #8cd0ff; margin-bottom: 4px;">${this.escapeHtml(c.occupation)} | ${this.escapeHtml(c.species || '人类')}</div>
            <div style="font-size: 0.84rem; color: #bbb; margin-bottom: 4px;"><b>核心性格:</b> ${this.escapeHtml(c.personalityCore)}</div>
            <div style="font-size: 0.84rem; color: #ffe08c; margin-bottom: 4px;"><b>自发愿望:</b> ${this.escapeHtml(c.coreGoal)}</div>
            <div style="font-size: 0.8rem; color: #8cffc1;"><b>独特差异亮点:</b> ${this.escapeHtml(c.differentiationHighlight || '独特反差设计')}</div>
          </div>
        `).join('');

        cont.querySelectorAll('.ml-candidate-card').forEach(card => {
          card.addEventListener('click', () => {
            cont.querySelectorAll('.ml-candidate-card').forEach(cc => cc.classList.remove('selected'));
            card.classList.add('selected');
            const idx = parseInt(card.getAttribute('data-idx'), 10);
            selectedCandidate = candidatesList[idx];
            modalRoot.querySelector('#ml-wizard-next').style.display = 'inline-flex';
            modalRoot.querySelector('#ml-wizard-next').textContent = '选择此候选并进入第二阶段';
          });
        });
      } catch (err) {
        alert('候选生成失败: ' + err.message);
      } finally {
        genCandidatesBtn.disabled = false;
        genCandidatesBtn.innerHTML = '<i class="fa-solid fa-lightbulb"></i> 重新生成候选概念';
      }
    });

    // Step 2 & 3 flow
    const nextBtn = modalRoot.querySelector('#ml-wizard-next');
    let currentStep = 1;

    nextBtn.addEventListener('click', async () => {
      if (currentStep === 1) {
        if (!selectedCandidate) return;
        currentStep = 2;
        modalRoot.querySelector('#ml-wizard-step1').style.display = 'none';
        modalRoot.querySelector('#ml-wizard-step2').style.display = 'block';
        nextBtn.style.display = 'none';

        try {
          const genRes = await this.engine.generateFullNPC(this.currentWorld.worldId, selectedCandidate);
          generatedNPC = genRes.npc;
          const divReport = genRes.diversityReport;

          const statusEl = modalRoot.querySelector('#ml-step2-status');
          const resultEl = modalRoot.querySelector('#ml-step2-result');
          statusEl.style.display = 'none';
          resultEl.style.display = 'block';

          resultEl.innerHTML = `
            ${!divReport.passed ? `
              <div class="ml-diversity-alert">
                <b>⚠️ 防同质化分析提醒：</b>检测到与现有角色存在局部重合，建议：<br>
                ${divReport.suggestions.map(s => `• ${this.escapeHtml(s)}`).join('<br>')}
              </div>
            ` : `
              <div style="background: rgba(46,125,50,0.15); border: 1px solid rgba(46,125,50,0.4); color: #81c784; padding: 8px 12px; border-radius: 6px; font-size: 0.85rem; margin-bottom: 12px;">
                <b>✅ 防同质化校验通过：</b>多维差异性良好，无模板化雷同。
              </div>
            `}

            <div class="ml-card">
              <h4 style="margin: 0 0 8px 0; color: #ff7ebb;">${this.escapeHtml(generatedNPC.identity.name)} (档案就绪)</h4>
              <div style="font-size: 0.85rem; color: #ccc; line-height: 1.5;">
                <b>身份定位:</b> ${this.escapeHtml(generatedNPC.identity.occupation)} (${this.escapeHtml(generatedNPC.identity.socialRole || '平民')})<br>
                <b>外貌轮廓:</b> ${this.escapeHtml(generatedNPC.appearance.summary)}<br>
                <b>性格特质:</b> ${generatedNPC.personality.traits.map(t => `<span class="ml-tag ml-tag-yellow">${this.escapeHtml(t)}</span>`).join('')}<br>
                <b>自我防御机制:</b> ${generatedNPC.personality.defenseMechanisms.join('、')}<br>
                <b>底线拒绝事项:</b> <span style="color:#ff8c8c;">${generatedNPC.desiresAndBoundaries.boundaries.refused.join(' / ')}</span><br>
                <b>自主动机与近期行动:</b> ${generatedNPC.agency.shortTermGoals.join('; ')}
              </div>
            </div>
          `;

          nextBtn.style.display = 'inline-flex';
          nextBtn.textContent = '进入第三阶段 (建立关系与记忆)';
        } catch (err) {
          alert('深度生成失败: ' + err.message);
          closeWizard();
        }
      } else if (currentStep === 2) {
        currentStep = 3;
        modalRoot.querySelector('#ml-wizard-step2').style.display = 'none';
        modalRoot.querySelector('#ml-wizard-step3').style.display = 'block';
        nextBtn.style.display = 'none';

        try {
          let userName = '主角';
          if (typeof SillyTavern !== 'undefined' && SillyTavern.getContext) {
            userName = SillyTavern.getContext().name1 || '主角';
          }

          const initRes = await this.engine.initRelationshipAndMemory(generatedNPC.npcId, userName, '初次接触');
          const step3El = modalRoot.querySelector('#ml-step3-result');
          step3El.innerHTML = `
            <div class="ml-card">
              <h4 style="margin: 0 0 8px 0; color: #ff7ebb;">初遇心理罗盘建立完毕</h4>
              <div style="font-size: 0.85rem; color: #ccc;">
                <b>初识标签:</b> <span class="ml-tag ml-tag-pink">${this.escapeHtml(initRes.relationship.relationshipLabel)}</span><br>
                <b>戒备心:</b> ${initRes.relationship.dimensions.wariness} | <b>好感度:</b> ${initRes.relationship.dimensions.affection} | <b>亲密意愿:</b> ${initRes.relationship.dimensions.intimacyWillingness}<br>
                <b>初识主观记忆:</b> ${this.escapeHtml(initRes.memory.summary)}
              </div>
            </div>
          `;

          nextBtn.style.display = 'inline-flex';
          nextBtn.textContent = '完成并加入世界谱系';
        } catch (err) {
          alert('关系与记忆初始化失败: ' + err.message);
          closeWizard();
        }
      } else if (currentStep === 3) {
        closeWizard();
        this.showToast(`角色 [${generatedNPC.identity.name}] 已成功加入世界！`);
        await this.refresh();
      }
    });
  }

  // --- NPC Detail Modal ---
  openNPCDetailModal(npcId) {
    const npc = this.currentNPCs.find(n => n.npcId === npcId);
    if (!npc) return;

    const modalRoot = this.container.querySelector('#ml-modal-root');
    modalRoot.innerHTML = `
      <div class="ml-modal-overlay">
        <div class="ml-modal-box" style="max-width: 720px;">
          <div class="ml-modal-header">
            <h3 style="margin: 0; color: #ff7ebb;">
              ${this.escapeHtml(npc.identity.name)} · 深度档案 (因果全层)
            </h3>
            <button id="ml-modal-close" class="ml-btn ml-btn-secondary ml-btn-sm">✕</button>
          </div>
          <div class="ml-modal-body" style="font-size: 0.86rem; color: #ccc; line-height: 1.6;">
            <div class="ml-card">
              <h4 style="margin: 0 0 6px 0; color: #8cd0ff;">身份与世界定位</h4>
              <div>职业: ${this.escapeHtml(npc.identity.occupation)} | 种族: ${this.escapeHtml(npc.identity.species)} | 年龄: ${npc.identity.age?.value || '已成年'}岁 (${npc.identity.age?.notes || '合规成年'})</div>
              <div>出身背景: ${this.escapeHtml(npc.worldContext?.origin || '未知')} - ${this.escapeHtml(npc.worldContext?.background || '无')}</div>
            </div>

            <div class="ml-card">
              <h4 style="margin: 0 0 6px 0; color: #8cd0ff;">外貌与生活痕迹</h4>
              <div>${this.escapeHtml(npc.appearance?.summary || '无外貌概括')}</div>
              <div style="margin-top: 4px;"><b>细致特征:</b> ${(npc.appearance?.features || []).join('； ')}</div>
              <div><b>着装偏好:</b> ${this.escapeHtml(npc.appearance?.clothing || '无')}</div>
              <div><b>辨识标记/痕迹:</b> ${(npc.appearance?.distinctiveMarks || []).join('； ')}</div>
            </div>

            <div class="ml-card">
              <h4 style="margin: 0 0 6px 0; color: #8cd0ff;">心理因果与防御机制</h4>
              <div><b>性格特质:</b> ${(npc.personality?.traits || []).join('、')}</div>
              <div><b>自我认知:</b> ${this.escapeHtml(npc.personality?.selfImage || '无')}</div>
              <div><b>心理防御机制:</b> ${(npc.personality?.defenseMechanisms || []).join('、')}</div>
              <div><b>内心矛盾:</b> ${(npc.personality?.contradictions || []).join('、')}</div>
              <div><b>说话口吻:</b> ${this.escapeHtml(npc.behavior?.speechStyle || '常规')}</div>
            </div>

            <div class="ml-card">
              <h4 style="margin: 0 0 6px 0; color: #8cd0ff;">欲望、自主意志与底线</h4>
              <div><b>核心愿望:</b> ${(npc.desiresAndBoundaries?.goals || []).join('； ')}</div>
              <div><b>乐意配合:</b> ${(npc.desiresAndBoundaries?.boundaries?.willing || []).join('； ')}</div>
              <div><b>条件性妥协:</b> ${(npc.desiresAndBoundaries?.boundaries?.conditional || []).join('； ')}</div>
              <div style="color: #ff8c8c;"><b>坚决拒绝的底线:</b> ${(npc.desiresAndBoundaries?.boundaries?.refused || []).join('； ')}</div>
            </div>

            <div class="ml-card">
              <h4 style="margin: 0 0 6px 0; color: #8cd0ff;">经历与成因故事</h4>
              <div>${this.escapeHtml(npc.history?.originStory || '暂无')}</div>
            </div>
          </div>
          <div class="ml-modal-footer">
            <button id="ml-modal-close-btn" class="ml-btn ml-btn-secondary">关闭</button>
          </div>
        </div>
      </div>
    `;

    const close = () => { modalRoot.innerHTML = ''; };
    modalRoot.querySelector('#ml-modal-close').addEventListener('click', close);
    modalRoot.querySelector('#ml-modal-close-btn').addEventListener('click', close);
  }

  // --- Jailbreak & Anti-Truncation Settings ---
  async loadJailbreakSettings() {
    try {
      const saved = await this.storage.getSetting('ml_jailbreak_config');
      if (saved && typeof saved === 'object') {
        this.jailbreakConfig = {
          ...getDefaultJailbreakConfig(),
          ...saved,
          items: cloneItems(saved.items || PRESET_UNIVERSAL_ITEMS),
        };
      } else {
        this.jailbreakConfig = getDefaultJailbreakConfig();
        await this.storage.setSetting('ml_jailbreak_config', this.jailbreakConfig);
      }
      this.renderJailbreakSettings();
    } catch (e) {
      console.warn('[MyriadLives UI] loadJailbreakSettings error:', e);
    }
  }

  renderJailbreakSettings() {
    const enabledEl = this.container.querySelector('#ml-jb-enabled');
    const presetEl = this.container.querySelector('#ml-jb-preset');
    const maxTokensEl = this.container.querySelector('#ml-jb-max-tokens');
    const tempEl = this.container.querySelector('#ml-jb-temperature');
    const listEl = this.container.querySelector('#ml-jb-items-list');

    if (enabledEl) enabledEl.checked = this.jailbreakConfig.enabled !== false;
    if (presetEl) presetEl.value = this.jailbreakConfig.activePreset || 'universal';
    if (maxTokensEl) maxTokensEl.value = this.jailbreakConfig.maxTokens || 4096;
    if (tempEl) tempEl.value = this.jailbreakConfig.temperature ?? 0.7;

    if (!listEl) return;

    const items = this.jailbreakConfig.items || [];
    if (items.length === 0) {
      listEl.innerHTML = '<div style="color: #888; font-size: 0.82rem; text-align: center; padding: 12px;">当前无破限条目，点击“+ 新增条目”或切换预设。</div>';
      return;
    }

    listEl.innerHTML = items.map((item, idx) => `
      <div class="ml-jb-item-row" data-idx="${idx}" style="background: rgba(0,0,0,0.25); border: 1px solid rgba(255,255,255,0.08); border-radius: 6px; padding: 8px;">
        <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 6px;">
          <input type="checkbox" class="ml-jb-item-enabled" data-idx="${idx}" ${item.enabled !== false ? 'checked' : ''} title="启用该条破限消息" />
          <select class="ml-select ml-jb-item-pos" data-idx="${idx}" style="width: auto; padding: 2px 6px; font-size: 0.78rem;">
            <option value="beforeUser" ${item.position === 'beforeUser' ? 'selected' : ''}>前置 (beforeUser)</option>
            <option value="afterUser" ${item.position === 'afterUser' ? 'selected' : ''}>预填后置 (afterUser)</option>
            <option value="tail" ${item.position === 'tail' ? 'selected' : ''}>尾声收束 (tail)</option>
          </select>
          <select class="ml-select ml-jb-item-role" data-idx="${idx}" style="width: auto; padding: 2px 6px; font-size: 0.78rem;">
            <option value="user" ${item.role === 'user' ? 'selected' : ''}>role: user</option>
            <option value="assistant" ${item.role === 'assistant' ? 'selected' : ''}>role: assistant</option>
            <option value="system" ${item.role === 'system' ? 'selected' : ''}>role: system</option>
          </select>
          <button class="ml-btn ml-btn-secondary ml-btn-sm ml-jb-item-del" data-idx="${idx}" style="margin-left: auto; padding: 2px 8px; color: #ff8c8c;">删除</button>
        </div>
        <textarea class="ml-textarea ml-jb-item-content" data-idx="${idx}" rows="3" style="font-size: 0.8rem; width: 100%; box-sizing: border-box;">${this.escapeHtml(item.content)}</textarea>
      </div>
    `).join('');

    listEl.querySelectorAll('.ml-jb-item-del').forEach(btn => {
      btn.addEventListener('click', () => {
        this.syncJailbreakFromDOM();
        const i = Number(btn.getAttribute('data-idx'));
        this.jailbreakConfig.items.splice(i, 1);
        this.jailbreakConfig.activePreset = 'custom';
        this.renderJailbreakSettings();
      });
    });
  }

  syncJailbreakFromDOM() {
    const enabledEl = this.container.querySelector('#ml-jb-enabled');
    const presetEl = this.container.querySelector('#ml-jb-preset');
    const maxTokensEl = this.container.querySelector('#ml-jb-max-tokens');
    const tempEl = this.container.querySelector('#ml-jb-temperature');
    const rows = this.container.querySelectorAll('.ml-jb-item-row');

    if (enabledEl) this.jailbreakConfig.enabled = enabledEl.checked;
    if (presetEl) this.jailbreakConfig.activePreset = presetEl.value;
    if (maxTokensEl) this.jailbreakConfig.maxTokens = Math.max(1024, Number(maxTokensEl.value) || 4096);
    if (tempEl) this.jailbreakConfig.temperature = Number(tempEl.value) || 0.7;

    if (rows && rows.length > 0) {
      const updatedItems = [];
      rows.forEach((row, idx) => {
        const enabled = row.querySelector('.ml-jb-item-enabled')?.checked !== false;
        const position = row.querySelector('.ml-jb-item-pos')?.value || 'beforeUser';
        const role = row.querySelector('.ml-jb-item-role')?.value || 'user';
        const content = row.querySelector('.ml-jb-item-content')?.value || '';
        updatedItems.push({
          id: this.jailbreakConfig.items?.[idx]?.id || `jb_${Date.now()}_${idx}`,
          enabled,
          position,
          role,
          content,
        });
      });
      this.jailbreakConfig.items = updatedItems;
    }
  }

  handleJailbreakPresetChange(presetValue) {
    this.syncJailbreakFromDOM();
    this.jailbreakConfig.activePreset = presetValue;
    if (presetValue === 'universal') {
      this.jailbreakConfig.contentMode = 'SFW';
      this.jailbreakConfig.items = cloneItems(PRESET_UNIVERSAL_ITEMS);
    } else if (presetValue === 'nsfw') {
      this.jailbreakConfig.contentMode = 'NSFW';
      this.jailbreakConfig.items = cloneItems(PRESET_NSFW_ITEMS);
    } else if (presetValue === 'lightweight') {
      this.jailbreakConfig.items = cloneItems(PRESET_LIGHTWEIGHT_ITEMS);
    }
    this.renderJailbreakSettings();
  }

  handleAddJailbreakItem() {
    this.syncJailbreakFromDOM();
    this.jailbreakConfig.activePreset = 'custom';
    this.jailbreakConfig.items.push({
      id: `jb_custom_${Date.now()}`,
      enabled: true,
      position: 'afterUser',
      role: 'assistant',
      content: '收到指令，我将严格按照要求输出完整的 JSON 数据：\n```json\n{',
    });
    this.renderJailbreakSettings();
  }

  async handleResetJailbreak() {
    this.jailbreakConfig = getDefaultJailbreakConfig();
    await this.storage.setSetting('ml_jailbreak_config', this.jailbreakConfig);
    this.renderJailbreakSettings();
    this.showToast('已恢复默认多轮破限与防截断配置');
  }

  async handleSaveJailbreak() {
    this.syncJailbreakFromDOM();
    await this.storage.setSetting('ml_jailbreak_config', this.jailbreakConfig);
    this.showToast('破限与防截断配置已保存并生效！');
  }

  // --- Export & Import ---
  async handleExportData() {
    try {
      const data = await this.storage.exportAll();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `myriad_lives_backup_${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      this.showToast('数据导出成功');
    } catch (e) {
      alert('导出失败: ' + e.message);
    }
  }

  async handleImportData(e) {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (evt) => {
      try {
        const json = JSON.parse(evt.target.result);
        await this.storage.importAll(json);
        this.showToast('数据导入成功！');
        await this.refresh();
      } catch (err) {
        alert('导入解析失败: ' + err.message);
      }
    };
    reader.readAsText(file);
  }

  showToast(msg) {
    if (typeof toastr !== 'undefined') {
      toastr.success(msg, '万象众生');
    } else {
      console.log('[MyriadLives]', msg);
    }
  }

  escapeHtml(str) {
    if (!str || typeof str !== 'string') return '';
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }
}
