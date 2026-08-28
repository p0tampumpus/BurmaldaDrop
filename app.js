'use strict';

// ============================================================
// BurmaldaDrop — app.js
// Полностью локальная браузерная игра. Без backend.
// Все данные игрока хранятся в localStorage.
// Данные о футажах загружаются из mell.json через fetch().
// ============================================================

// ============================================================
// КОНФИГУРАЦИЯ РЕДКОСТЕЙ
// Единственное место, где определяются редкости, их порядок,
// названия, цены и цвета.
// Чтобы изменить цену — меняй только здесь.
// ============================================================
const RARITY_CONFIG = {
  ordinary: {
    label: 'Обычный',
    price: 10,
    color: '#475569',
    order: 0
  },
  rare: {
    label: 'Редкий',
    price: 15, // Шанс с Обычного: 10 / 15 = 66.67%
    color: '#0284C7',
    order: 1
  },
  prost_krut: {
    label: 'Прост Крут',
    price: 30, // Шанс с Редкого: 15 / 30 = 50.00%
    color: '#16A34A',
    order: 2
  },
  mythical: {
    label: 'Мифический',
    price: 80, // Шанс с Прост Крут: 30 / 80 = 37.50%
    color: '#7C3AED',
    order: 3
  },
  burmalda: {
    label: 'Бурмалда',
    price: 400, // Шанс с Мифического: 80 / 400 = 20.00%
    color: '#E11D48',
    order: 4
  },
  super_burmalda: {
    label: 'Супер Дупер Бурмалда',
    price: 2500, // Шанс с Бурмалды: 400 / 2500 = 16.00%
    color: '#DC2626',
    order: 5
  },
  hammam: {
    label: 'Хаммам',
    price: 1000000,
    color: '#B45309',
    order: 6,
    canBuy: false  // Хаммам нельзя купить на рынке
  }
};

// Порядок редкостей от низшей к высшей (без hammam в рынке)
const RARITY_ORDER = ['ordinary', 'rare', 'prost_krut', 'mythical', 'burmalda', 'super_burmalda', 'hammam'];

// ============================================================
// КОЭФФИЦИЕНТ ПРОДАЖИ
// Изменив это одно число, меняешь цену продажи всех предметов.
// 1.0 = продаётся по полной цене редкости.
// 0.5 = продаётся за половину цены.
// ============================================================
const SELL_MULTIPLIER = 1.0;

// ============================================================
// ДНЕВНОЙ ЛИМИТ КЛИКЕРА
// ============================================================
const DAILY_CLICK_LIMIT = 1000;
const COINS_PER_CLICK = 1;

// ============================================================
// localStorage ключ
// ============================================================
const SAVE_KEY = 'burmaldaDrop_save';

// ============================================================
// СОСТОЯНИЕ ПО УМОЛЧАНИЮ
// ============================================================
const DEFAULT_STATE = {
  playerName: 'Бурмалдец',
  coins: 0,
  inventory: [],
  statistics: {
    upgrades: 0,
    successfulUpgrades: 0,
    failedUpgrades: 0,
    totalBought: 0,
    totalSold: 0,
    burmaldasReceived: 0,
    hammamReceived: false
  },
  dailyClickData: {
    date: null,    // ISO строка даты (YYYY-MM-DD)
    amount: 0      // сколько коинов накликано сегодня
  },
  achievements: []
  // achievements — массив строк (id полученных достижений)
  // Когда система достижений будет реализована,
  // сюда попадут id разблокированных достижений.
};

// ============================================================
// ГЛОБАЛЬНЫЕ ПЕРЕМЕННЫЕ
// ============================================================
let playerState = null;   // Текущее состояние игрока
let allClips = [];        // Все клипы из mell.json
let selectedInstanceId = null;  // Выбранный экземпляр из инвентаря
let selectedTargetClipId = null; // Выбранный целевой футаж (ID конкретного клипа)
let spinningSourceClip = null;   // Клип в левом лотке во время вращения
let spinningTargetClip = null;   // Клип в правом лотке во время вращения
let isSpinning = false;   // Блокировка во время вращения колеса

// ============================================================
// ЗАГРУЗКА И СОХРАНЕНИЕ СОСТОЯНИЯ
// ============================================================

/**
 * Загружает состояние игрока из localStorage.
 * Если сохранения нет — возвращает дефолтное состояние.
 * Если сохранение повреждено — тоже возвращает дефолтное.
 */
function loadPlayerState() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return JSON.parse(JSON.stringify(DEFAULT_STATE));
    const parsed = JSON.parse(raw);
    // Мёрджим с дефолтным, чтобы новые поля появлялись при обновлении
    return deepMergeWithDefault(DEFAULT_STATE, parsed);
  } catch (e) {
    console.warn('BurmaldaDrop: не удалось прочитать сохранение, начинаем заново.', e);
    return JSON.parse(JSON.stringify(DEFAULT_STATE));
  }
}

/**
 * Сохраняет текущее состояние игрока в localStorage.
 */
function savePlayerState() {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(playerState));
  } catch (e) {
    console.error('BurmaldaDrop: не удалось сохранить состояние!', e);
    showToast('⚠️ Ошибка сохранения!');
  }
}

/**
 * Вспомогательная функция: мёрджит дефолтный объект с сохранённым,
 * чтобы не потерять новые поля при обновлении игры.
 */
function deepMergeWithDefault(defaults, saved) {
  const result = JSON.parse(JSON.stringify(defaults));
  for (const key in saved) {
    if (saved[key] !== null && typeof saved[key] === 'object' && !Array.isArray(saved[key])) {
      result[key] = deepMergeWithDefault(result[key] || {}, saved[key]);
    } else {
      result[key] = saved[key];
    }
  }
  return result;
}

// ============================================================
// ГЕНЕРАЦИЯ УНИКАЛЬНОГО ID
// ============================================================
function generateInstanceId() {
  return `inst_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

// ============================================================
// ПОЛУЧИТЬ СЕГОДНЯШНЮЮ ДАТУ В ФОРМАТЕ YYYY-MM-DD
// ============================================================
function getTodayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// ============================================================
// УПРАВЛЕНИЕ ТЕМОЙ (СВЕТЛАЯ / ТЁМНАЯ)
// ============================================================
const THEME_KEY = 'burmaldaDrop_theme';

function initTheme() {
  const savedTheme = localStorage.getItem(THEME_KEY) || 'light';
  applyTheme(savedTheme);
}

function applyTheme(theme) {
  const iconEl = document.getElementById('theme-icon');
  if (theme === 'dark') {
    document.documentElement.setAttribute('data-theme', 'dark');
    if (iconEl) iconEl.textContent = '☀️';
  } else {
    document.documentElement.removeAttribute('data-theme');
    if (iconEl) iconEl.textContent = '🌙';
  }
}

function toggleTheme() {
  const currentTheme = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
  const newTheme = currentTheme === 'dark' ? 'light' : 'dark';
  localStorage.setItem(THEME_KEY, newTheme);
  applyTheme(newTheme);
}

// ============================================================
// ИНИЦИАЛИЗАЦИЯ — ТОЧКА ВХОДА
// ============================================================
async function init() {
  // 0. Инициализируем тему
  initTheme();

  // 1. Загружаем состояние игрока
  playerState = loadPlayerState();

  // 2. Загружаем mell.json
  try {
    const resp = await fetch('mell.json');
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = await resp.json();
    if (!data.clips || !Array.isArray(data.clips)) throw new Error('Нет поля clips в mell.json');
    allClips = data.clips;
  } catch (e) {
    showError(`Не удалось загрузить mell.json: ${e.message}`);
    return;
  }

  // 3. Прячем экран ошибки если он вдруг был показан
  document.getElementById('error-screen').classList.add('hidden');

  // 4. Рендерим UI
  renderAll();

  // 5. Навешиваем обработчики событий
  bindEvents();
}

// ============================================================
// ГЛАВНЫЙ РЕНДЕР
// ============================================================
function renderAll() {
  renderCoinDisplay();
  renderClicker();
  renderInventory();
  renderMarket();
  renderTargetRarityPanel();
  renderUpgradeButton();
}

// ============================================================
// МОНЕТЫ
// ============================================================
function renderCoinDisplay() {
  document.getElementById('coin-count').textContent = formatNumber(playerState.coins);
}

// ============================================================
// КЛИКЕР
// ============================================================
function renderClicker() {
  const btn = document.getElementById('btn-clicker');
  const todayEl = document.getElementById('clicker-today');
  const label = document.getElementById('clicker-label');

  // Сбрасываем дневной лимит если наступил новый день
  const today = getTodayStr();
  if (playerState.dailyClickData.date !== today) {
    playerState.dailyClickData.date = today;
    playerState.dailyClickData.amount = 0;
    savePlayerState();
  }

  const clicked = playerState.dailyClickData.amount;
  todayEl.textContent = clicked;

  if (clicked >= DAILY_CLICK_LIMIT) {
    btn.disabled = true;
    label.textContent = 'ДНЕВНОЙ ЛИМИТ ДОСТИГНУТ';
  } else {
    btn.disabled = false;
    label.textContent = 'БУРМАЛДИТЬ КОИНЫ';
  }
}

function handleClicker() {
  const today = getTodayStr();
  if (playerState.dailyClickData.date !== today) {
    playerState.dailyClickData.date = today;
    playerState.dailyClickData.amount = 0;
  }

  if (playerState.dailyClickData.amount >= DAILY_CLICK_LIMIT) return;

  playerState.coins += COINS_PER_CLICK;
  playerState.dailyClickData.amount += COINS_PER_CLICK;
  savePlayerState();
  renderCoinDisplay();
  renderClicker();
  renderMarket(); // обновить disabled на кнопках покупки

  // Анимация нажатия
  const icon = document.getElementById('clicker-icon');
  icon.textContent = '✨';
  setTimeout(() => { icon.textContent = '💰'; }, 200);
}

// ============================================================
// ИНВЕНТАРЬ
// ============================================================
function renderInventory() {
  const grid = document.getElementById('inventory-grid');
  const empty = document.getElementById('inventory-empty');
  grid.innerHTML = '';

  if (playerState.inventory.length === 0) {
    empty.style.display = '';
    return;
  }
  empty.style.display = 'none';

  for (const instance of playerState.inventory) {
    const clip = allClips.find(c => c.id === instance.clipId);
    if (!clip) continue; // защита от orphan-инстансов

    const card = buildClipCard(clip, {
      mode: 'inventory',
      instanceId: instance.instanceId,
      selected: instance.instanceId === selectedInstanceId
    });
    grid.appendChild(card);
  }
}

// ============================================================
// РЫНОК
// ============================================================
function renderMarket() {
  const grid = document.getElementById('market-grid');
  grid.innerHTML = '';

  // Показываем все клипы, кроме hammam
  const marketClips = allClips.filter(c => c.rarity !== 'hammam');

  for (const clip of marketClips) {
    const card = buildClipCard(clip, { mode: 'market' });
    grid.appendChild(card);
  }
}

// ============================================================
// СТРОИМ КАРТОЧКУ ФУТАЖА
// mode: 'market' | 'inventory'
// ============================================================
function buildClipCard(clip, options = {}) {
  const { mode, instanceId, selected } = options;
  const rarityConf = RARITY_CONFIG[clip.rarity] || {};
  const label = rarityConf.label || clip.rarity;
  const price = rarityConf.price || 0;

  const card = document.createElement('div');
  card.className = 'clip-card';
  if (selected) card.classList.add('selected');
  if (clip.rarity === 'hammam') card.classList.add('rarity-hammam-card');

  // Видео
  const video = document.createElement('video');
  video.className = 'clip-card-video';
  video.src = `mellstroy/${clip.file}`;
  video.muted = true;
  video.loop = true;
  video.preload = 'metadata';
  video.setAttribute('playsinline', '');

  // Воспроизводим при hover
  card.addEventListener('mouseenter', () => { video.play().catch(() => {}); });
  card.addEventListener('mouseleave', () => { video.pause(); });

  // Клик по видео — открываем превью
  video.addEventListener('click', (e) => {
    e.stopPropagation();
    openClipPreview(clip);
  });

  // Инфо
  const info = document.createElement('div');
  info.className = 'clip-card-info';

  const nameEl = document.createElement('div');
  nameEl.className = 'clip-card-name';
  nameEl.textContent = clip.name;
  nameEl.title = clip.name;

  const rarityEl = document.createElement('div');
  rarityEl.className = `clip-card-rarity rarity-${clip.rarity}`;
  rarityEl.textContent = label;

  const priceEl = document.createElement('div');
  priceEl.className = 'clip-card-price';
  priceEl.textContent = `🪙 ${formatNumber(price)}`;

  info.appendChild(nameEl);
  info.appendChild(rarityEl);
  info.appendChild(priceEl);

  // Кнопки действий
  const actions = document.createElement('div');
  actions.className = 'clip-card-actions';

  if (mode === 'market') {
    const buyBtn = document.createElement('button');
    buyBtn.className = 'btn-buy';
    buyBtn.textContent = 'Купить';
    buyBtn.disabled = playerState.coins < price;
    buyBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      handleBuy(clip);
    });
    actions.appendChild(buyBtn);
  }

  if (mode === 'inventory') {
    const selectBtn = document.createElement('button');
    selectBtn.className = 'btn-select';
    selectBtn.textContent = selected ? '✓ Выбран' : 'Апгрейд';
    selectBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      handleSelectForUpgrade(instanceId);
    });
    actions.appendChild(selectBtn);

    // Хаммам нельзя продать
    if (clip.rarity !== 'hammam') {
      const sellPrice = Math.floor(price * SELL_MULTIPLIER);
      const sellBtn = document.createElement('button');
      sellBtn.className = 'btn-sell';
      sellBtn.textContent = `Продать`;
      sellBtn.title = `🪙 ${formatNumber(sellPrice)}`;
      sellBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        handleSell(instanceId);
      });
      actions.appendChild(sellBtn);
    }
  }

  card.appendChild(video);
  card.appendChild(info);
  card.appendChild(actions);

  return card;
}

// ============================================================
// ПОКУПКА
// ============================================================
function handleBuy(clip) {
  const price = RARITY_CONFIG[clip.rarity]?.price ?? 0;
  if (playerState.coins < price) {
    showToast('💸 Не хватает коинов!');
    return;
  }

  // Хаммам нельзя купить
  if (clip.rarity === 'hammam') {
    showToast('🚫 Хаммам нельзя купить!');
    return;
  }

  playerState.coins -= price;
  playerState.inventory.push({
    instanceId: generateInstanceId(),
    clipId: clip.id
  });
  playerState.statistics.totalBought++;
  savePlayerState();

  renderCoinDisplay();
  renderInventory();
  renderMarket(); // обновить disabled на кнопках покупки
  showToast(`✅ Куплен: ${clip.name}`);
}

// ============================================================
// ПРОДАЖА
// ============================================================
function handleSell(instanceId) {
  const idx = playerState.inventory.findIndex(i => i.instanceId === instanceId);
  if (idx === -1) return;

  const instance = playerState.inventory[idx];
  const clip = allClips.find(c => c.id === instance.clipId);
  if (!clip) return;

  // Хаммам нельзя продать
  if (clip.rarity === 'hammam') {
    showToast('🚫 Хаммам нельзя продать!');
    return;
  }

  const price = RARITY_CONFIG[clip.rarity]?.price ?? 0;
  const sellPrice = Math.floor(price * SELL_MULTIPLIER);

  playerState.inventory.splice(idx, 1);
  playerState.coins += sellPrice;
  playerState.statistics.totalSold++;

  // Если продали выбранный для апгрейда — сбрасываем выбор
  if (selectedInstanceId === instanceId) {
    selectedInstanceId = null;
    selectedTargetClipId = null;
    renderSourceSlot();
    renderTargetSlot();
  }

  savePlayerState();
  renderCoinDisplay();
  renderInventory();
  renderMarket();
  renderTargetRarityPanel();
  renderUpgradeButton();
  showToast(`💰 Продан: ${clip.name} за 🪙 ${formatNumber(sellPrice)}`);
}

// ============================================================
// ВЫБОР ФУТАЖА ДЛЯ АПГРЕЙДА
// ============================================================
function handleSelectForUpgrade(instanceId) {
  // Если нажали на уже выбранный — снимаем выбор
  if (selectedInstanceId === instanceId) {
    selectedInstanceId = null;
    selectedTargetClipId = null;
  } else {
    selectedInstanceId = instanceId;
    selectedTargetClipId = null; // сбрасываем целевой клип при смене источника
  }

  renderInventory();
  renderSourceSlot();
  renderTargetRarityPanel();
  renderTargetSlot();
  renderUpgradeButton();
  updateWheelDisplay();
}

// ============================================================
// РЕНДЕР СЛОТА ИСТОЧНИКА (левый верхний)
// ============================================================
function renderSourceSlot() {
  const slot = document.getElementById('source-card');
  slot.innerHTML = '';

  const clip = (isSpinning && spinningSourceClip)
    ? spinningSourceClip
    : (selectedInstanceId ? allClips.find(c => c.id === playerState.inventory.find(i => i.instanceId === selectedInstanceId)?.clipId) : null);

  if (!clip) {
    slot.className = 'clip-slot empty';
    return;
  }

  const rarityConf = RARITY_CONFIG[clip.rarity] || {};
  slot.className = `clip-slot filled border-${clip.rarity}`;

  const video = document.createElement('video');
  video.src = `mellstroy/${clip.file}`;
  video.muted = true;
  video.loop = true;
  video.autoplay = true;
  video.setAttribute('playsinline', '');
  video.style.cssText = 'width:100%;border-radius:6px;max-height:80px;object-fit:cover;border:1.5px solid var(--ink);';

  const nameEl = document.createElement('div');
  nameEl.className = 'slot-clip-name';
  nameEl.textContent = clip.name;

  const rarityEl = document.createElement('div');
  rarityEl.className = `slot-rarity-label rarity-${clip.rarity}`;
  rarityEl.textContent = rarityConf.label || clip.rarity;

  slot.appendChild(video);
  slot.appendChild(nameEl);
  slot.appendChild(rarityEl);
}

// ============================================================
// ФОРМАТИРОВАНИЕ ПРОЦЕНТА ШАНСА
// ============================================================
function formatChance(chance) {
  const pct = chance * 100;
  if (pct < 0.001) return pct.toFixed(4) + '%';
  if (pct < 0.01) return pct.toFixed(3) + '%';
  if (pct < 1) return pct.toFixed(2) + '%';
  return pct.toFixed(2) + '%';
}

// ============================================================
// ПАНЕЛЬ ВЫБОРА ЦЕЛЕВОГО ФУТАЖА (ВСЕ КЛИПЫ ВЫШЕ ПО РЕДКОСТИ)
// ============================================================
function renderTargetRarityPanel() {
  const list = document.getElementById('target-rarity-list');
  list.innerHTML = '';

  if (!selectedInstanceId) {
    const hint = document.createElement('div');
    hint.className = 'empty-hint';
    hint.textContent = 'Сначала выбери футаж из инвентаря';
    list.appendChild(hint);
    return;
  }

  const instance = playerState.inventory.find(i => i.instanceId === selectedInstanceId);
  if (!instance) return;
  const sourceClip = allClips.find(c => c.id === instance.clipId);
  if (!sourceClip) return;

  const currentOrder = RARITY_CONFIG[sourceClip.rarity]?.order ?? -1;
  const sourcePrice = RARITY_CONFIG[sourceClip.rarity]?.price ?? 1;

  // Находим ВСЕ клипы, у которых редкость выше выбранного (кроме Хаммама — он улучшается через отдельный ритуал)
  const targetClips = allClips.filter(c => {
    if (c.rarity === 'hammam') return false;
    const targetOrder = RARITY_CONFIG[c.rarity]?.order ?? -1;
    return targetOrder > currentOrder;
  });

  if (targetClips.length === 0) {
    const hint = document.createElement('div');
    hint.className = 'empty-hint';
    hint.textContent = 'Это максимальная редкость! Выше футажей нет.';
    list.appendChild(hint);
    return;
  }

  // Сортируем: сначала по порядку редкости (от низшей к высшей), затем по алфавиту
  targetClips.sort((a, b) => {
    const orderA = RARITY_CONFIG[a.rarity]?.order ?? 0;
    const orderB = RARITY_CONFIG[b.rarity]?.order ?? 0;
    if (orderA !== orderB) return orderA - orderB;
    return a.name.localeCompare(b.name);
  });

  for (const tClip of targetClips) {
    const rarityConf = RARITY_CONFIG[tClip.rarity] || {};
    const targetPrice = rarityConf.price || 1;
    const chance = Math.min(sourcePrice / targetPrice, 1);

    const isHammamAlreadyGot = tClip.rarity === 'hammam' && playerState.statistics.hammamReceived;
    const isSelected = selectedTargetClipId === tClip.id;

    const card = document.createElement('div');
    card.className = 'target-clip-card';
    if (isSelected) card.classList.add('selected');
    if (isHammamAlreadyGot) card.style.opacity = '0.5';

    // Мини-превью видео
    const video = document.createElement('video');
    video.className = 'target-clip-thumb';
    video.src = `mellstroy/${tClip.file}`;
    video.muted = true;
    video.loop = true;
    video.preload = 'metadata';
    video.setAttribute('playsinline', '');

    card.addEventListener('mouseenter', () => { video.play().catch(() => {}); });
    card.addEventListener('mouseleave', () => { video.pause(); });

    // Инфо
    const details = document.createElement('div');
    details.className = 'target-clip-details';

    const nameEl = document.createElement('div');
    nameEl.className = 'target-clip-name';
    nameEl.textContent = tClip.name;
    nameEl.title = tClip.name;

    const metaEl = document.createElement('div');
    metaEl.className = 'target-clip-meta';

    const rarityBadge = document.createElement('span');
    rarityBadge.className = `clip-card-rarity rarity-${tClip.rarity}`;
    rarityBadge.textContent = rarityConf.label || tClip.rarity;

    const priceEl = document.createElement('span');
    priceEl.className = 'clip-card-price';
    priceEl.textContent = `🪙 ${formatNumber(targetPrice)}`;

    metaEl.appendChild(rarityBadge);
    metaEl.appendChild(priceEl);

    details.appendChild(nameEl);
    details.appendChild(metaEl);

    // Бейдж шанса
    const chanceBadge = document.createElement('div');
    chanceBadge.className = 'target-clip-chance-badge';
    if (isHammamAlreadyGot) {
      chanceBadge.textContent = 'УЖЕ ЕСТЬ';
      chanceBadge.style.background = '#E2E8F0';
    } else {
      chanceBadge.textContent = formatChance(chance);
    }

    card.appendChild(video);
    card.appendChild(details);
    card.appendChild(chanceBadge);

    card.addEventListener('click', () => {
      if (isHammamAlreadyGot) {
        showToast('🚫 У тебя уже есть Хаммам!');
        return;
      }
      selectedTargetClipId = tClip.id;
      renderTargetRarityPanel();
      renderTargetSlot();
      renderUpgradeButton();
      updateWheelDisplay();
    });

    list.appendChild(card);
  }
}

// ============================================================
// РЕНДЕР СЛОТА ЦЕЛИ (правый верхний)
// ============================================================
function renderTargetSlot() {
  const slot = document.getElementById('target-card');
  slot.innerHTML = '';

  const targetClip = (isSpinning && spinningTargetClip)
    ? spinningTargetClip
    : (selectedTargetClipId ? allClips.find(c => c.id === selectedTargetClipId) : null);

  if (!targetClip) {
    slot.className = 'clip-slot empty';
    return;
  }

  const rarityConf = RARITY_CONFIG[targetClip.rarity] || {};
  slot.className = `clip-slot filled border-${targetClip.rarity}`;

  const video = document.createElement('video');
  video.src = `mellstroy/${targetClip.file}`;
  video.muted = true;
  video.loop = true;
  video.autoplay = true;
  video.setAttribute('playsinline', '');
  video.style.cssText = 'width:100%;border-radius:6px;max-height:80px;object-fit:cover;border:1.5px solid var(--ink);';

  const nameEl = document.createElement('div');
  nameEl.className = 'slot-clip-name';
  nameEl.textContent = targetClip.name;

  const rarityEl = document.createElement('div');
  rarityEl.className = `slot-rarity-label rarity-${targetClip.rarity}`;
  rarityEl.textContent = rarityConf.label || targetClip.rarity;

  slot.appendChild(video);
  slot.appendChild(nameEl);
  slot.appendChild(rarityEl);
}

// ============================================================
// КНОПКА АПГРЕЙДА — состояние enabled/disabled
// ============================================================
function renderUpgradeButton() {
  const btn = document.getElementById('btn-upgrade');
  const ready = selectedInstanceId !== null
    && selectedTargetClipId !== null
    && !isSpinning;
  btn.disabled = !ready;
}

// ============================================================
// КОЛЕСО — ОБНОВЛЕНИЕ ВИЗУАЛА
// ============================================================
function updateWheelDisplay() {
  const percentEl = document.getElementById('wheel-percent');
  const arc = document.getElementById('wheel-success-arc');

  if (!selectedInstanceId || !selectedTargetClipId) {
    if (!isSpinning) {
      percentEl.textContent = '—';
      arc.setAttribute('d', '');
    }
    return;
  }

  const instance = playerState.inventory.find(i => i.instanceId === selectedInstanceId);
  if (!instance) return;
  const sourceClip = allClips.find(c => c.id === instance.clipId);
  if (!sourceClip) return;

  const targetClip = allClips.find(c => c.id === selectedTargetClipId);
  if (!targetClip) return;

  const currentPrice = RARITY_CONFIG[sourceClip.rarity]?.price ?? 1;
  const targetPrice = RARITY_CONFIG[targetClip.rarity]?.price ?? 1;
  const chance = Math.min(currentPrice / targetPrice, 1); // 0..1

  percentEl.textContent = formatChance(chance);

  // Рисуем дугу успеха
  drawWheelArc(arc, chance);
}

/**
 * Рисует дугу успеха на SVG-колесе.
 * Успешная зона начинается с 12 часов (угол -90° / сверху)
 * и идёт по часовой стрелке.
 */
function drawWheelArc(pathEl, chance) {
  if (chance <= 0) {
    pathEl.setAttribute('d', '');
    return;
  }
  if (chance >= 1) {
    // Полный круг
    pathEl.setAttribute('d', 'M100,10 A90,90 0 1,1 99.999,10 Z');
    return;
  }

  const cx = 100, cy = 100, r = 90;
  const startAngle = -Math.PI / 2; // 12 часов
  const endAngle = startAngle + 2 * Math.PI * chance;

  const x1 = cx + r * Math.cos(startAngle);
  const y1 = cy + r * Math.sin(startAngle);
  const x2 = cx + r * Math.cos(endAngle);
  const y2 = cy + r * Math.sin(endAngle);

  const largeArc = chance > 0.5 ? 1 : 0;

  const d = `M${cx},${cy} L${x1},${y1} A${r},${r} 0 ${largeArc},1 ${x2},${y2} Z`;
  pathEl.setAttribute('d', d);
}

/**
 * Анимирует вращение маркера с плавным кубическим замедлением.
 * @param {SVGElement} spinnerEl - SVG <g id="wheel-spinner"> элемент
 * @param {number} totalDeg - итоговый угол вращения в градусах
 * @param {number} duration - длительность в мс
 * @param {Function} onDone - коллбэк по завершении
 */
function spinWheel(spinnerEl, totalDeg, duration, onDone) {
  const startTime = performance.now();

  function easeOut(t) {
    return 1 - Math.pow(1 - t, 3);
  }

  function frame(now) {
    const elapsed = now - startTime;
    const t = Math.min(elapsed / duration, 1);
    const currentAngle = easeOut(t) * totalDeg;
    // Вращаем маркер вокруг центра колеса (100, 100)
    spinnerEl.setAttribute('transform', `rotate(${currentAngle}, 100, 100)`);

    if (t < 1) {
      requestAnimationFrame(frame);
    } else {
      spinnerEl.setAttribute('transform', `rotate(${totalDeg % 360}, 100, 100)`);
      setTimeout(onDone, 250);
    }
  }

  requestAnimationFrame(frame);
}

// ============================================================
// АНИМАЦИЯ КОЛЕСА И ЛОГИКА АПГРЕЙДА (СИНХРОНИЗИРОВАНО НА 100%)
// ============================================================
function performUpgrade() {
  if (isSpinning) return;
  if (!selectedInstanceId || !selectedTargetClipId) return;

  const instance = playerState.inventory.find(i => i.instanceId === selectedInstanceId);
  if (!instance) { showToast('⚠️ Футаж не найден!'); return; }
  const sourceClip = allClips.find(c => c.id === instance.clipId);
  if (!sourceClip) return;

  const targetClip = allClips.find(c => c.id === selectedTargetClipId);
  if (!targetClip) return;

  // Проверка на хаммам
  if (targetClip.rarity === 'hammam' && playerState.statistics.hammamReceived) {
    showToast('🚫 У тебя уже есть Хаммам!');
    return;
  }

  const currentPrice = RARITY_CONFIG[sourceClip.rarity]?.price ?? 1;
  const targetPrice = RARITY_CONFIG[targetClip.rarity]?.price ?? 1;
  const chance = Math.min(currentPrice / targetPrice, 1);

  // 1. Честно определяем результат (или 100% в Демо Режиме)
  const isSuccess = isDemoMode || (Math.random() < chance);

  // 2. Выбираем угол остановки строго в соответствии с результатом:
  // Зеленый сектор успеха: [0°, chance * 360°)
  // Темный сектор провала: [chance * 360°, 360°)
  const successArcDeg = chance * 360;
  let stopAngle;

  if (isSuccess) {
    // Строго внутри зеленой зоны
    if (successArcDeg > 6) {
      stopAngle = 3 + Math.random() * (successArcDeg - 6);
    } else {
      stopAngle = Math.random() * successArcDeg;
    }
  } else {
    // Строго внутри зоны провала
    const failArcDeg = 360 - successArcDeg;
    if (failArcDeg > 6) {
      stopAngle = successArcDeg + 3 + Math.random() * (failArcDeg - 6);
    } else {
      stopAngle = successArcDeg + Math.random() * failArcDeg;
    }
  }

  // 3. Сохраняем клипы для отображения в лотках и удаляем исходный футаж из инвентаря
  spinningSourceClip = sourceClip;
  spinningTargetClip = targetClip;

  const idxToRemove = playerState.inventory.findIndex(i => i.instanceId === selectedInstanceId);
  if (idxToRemove !== -1) {
    playerState.inventory.splice(idxToRemove, 1);
  }
  savePlayerState();

  isSpinning = true;
  renderInventory();
  renderUpgradeButton();

  // 4. ЦЕЛОЕ число полных оборотов + угол остановки
  const fullTurns = 5 + Math.floor(Math.random() * 3); // 5, 6 или 7 кругов
  const totalDeg = fullTurns * 360 + stopAngle;

  const spinnerEl = document.getElementById('wheel-spinner');

  spinWheel(spinnerEl, totalDeg, 4000, () => {
    playerState.statistics.upgrades++;

    if (isSuccess) {
      playerState.statistics.successfulUpgrades++;

      // Добавляем именно выигранный клип
      playerState.inventory.push({
        instanceId: generateInstanceId(),
        clipId: targetClip.id
      });

      if (targetClip.rarity === 'burmalda' || targetClip.rarity === 'super_burmalda') {
        playerState.statistics.burmaldasReceived++;
      }
      if (targetClip.rarity === 'hammam') {
        playerState.statistics.hammamReceived = true;
      }

      savePlayerState();
      showResultModal(true, sourceClip, targetClip, targetClip.rarity);
    } else {
      playerState.statistics.failedUpgrades++;
      savePlayerState();
      showResultModal(false, sourceClip, targetClip, targetClip.rarity);
    }

    // Сбрасываем выбранные клипы и лотки ПОСЛЕ завершения вращения
    spinningSourceClip = null;
    spinningTargetClip = null;
    selectedInstanceId = null;
    selectedTargetClipId = null;
    isSpinning = false;

    setTimeout(() => {
      spinnerEl.removeAttribute('transform');
      updateWheelDisplay();
      renderSourceSlot();
      renderTargetSlot();
      renderInventory();
      renderMarket();
      renderCoinDisplay();
      renderUpgradeButton();
      renderTargetRarityPanel();
    }, 400);
  });
}

// ============================================================
// ОТКРЫТЬ ПРЕВЬЮ КЛИПА
// ============================================================
function openClipPreview(clip) {
  const content = document.getElementById('clip-preview-content');
  const rarityConf = RARITY_CONFIG[clip.rarity] || {};
  content.innerHTML = `
    <h3 style="margin-bottom:0.75rem;font-weight:900;font-size:1.25rem;color:var(--ink);">${clip.name}</h3>
    <video
      src="mellstroy/${clip.file}"
      controls
      autoplay
      muted
      loop
      playsinline
      style="width:100%;border-radius:12px;border:2.5px solid var(--ink);box-shadow:4px 4px 0px var(--ink);max-height:60vh;background:#000;"
    ></video>
    <div style="margin-top:1rem;display:flex;gap:0.75rem;align-items:center;flex-wrap:wrap;">
      <span class="rarity-${clip.rarity}" style="font-weight:800;font-size:0.75rem;padding:0.25rem 0.65rem;border-radius:999px;border:1.5px solid var(--ink);box-shadow:1.5px 1.5px 0px var(--ink);">${rarityConf.label || clip.rarity}</span>
      <span style="font-weight:800;font-size:0.85rem;background:var(--pastel-yellow);padding:0.25rem 0.65rem;border-radius:999px;border:1.5px solid var(--ink);box-shadow:1.5px 1.5px 0px var(--ink);">🪙 ${formatNumber(rarityConf.price || 0)}</span>
    </div>
  `;
  openModal('modal-clip');
}

// ============================================================
// ПРОФИЛЬ
// ============================================================
function openProfile() {
  const input = document.getElementById('profile-name-input');
  input.value = playerState.playerName;

  const stats = document.getElementById('profile-stats');
  const hammamStatus = playerState.statistics.hammamReceived
    ? '<span style="color:#ffd600">🏆 ЕСТЬ!</span>'
    : '<span style="color:#777799">Нет</span>';

  stats.innerHTML = `
    <div class="stat-row">
      <span class="stat-label">🪙 Коинов</span>
      <span class="stat-value">${formatNumber(playerState.coins)}</span>
    </div>
    <div class="stat-row">
      <span class="stat-label">📦 Футажей в инвентаре</span>
      <span class="stat-value">${playerState.inventory.length}</span>
    </div>
    <div class="stat-row">
      <span class="stat-label">🔄 Всего апгрейдов</span>
      <span class="stat-value">${playerState.statistics.upgrades}</span>
    </div>
    <div class="stat-row">
      <span class="stat-label">✅ Успешных апгрейдов</span>
      <span class="stat-value" style="color:#00e676">${playerState.statistics.successfulUpgrades}</span>
    </div>
    <div class="stat-row">
      <span class="stat-label">❌ Неудачных апгрейдов</span>
      <span class="stat-value" style="color:#ff1744">${playerState.statistics.failedUpgrades}</span>
    </div>
    <div class="stat-row">
      <span class="stat-label">🛒 Куплено футажей</span>
      <span class="stat-value">${playerState.statistics.totalBought}</span>
    </div>
    <div class="stat-row">
      <span class="stat-label">💰 Продано футажей</span>
      <span class="stat-value">${playerState.statistics.totalSold}</span>
    </div>
    <div class="stat-row">
      <span class="stat-label">🏆 Хаммам</span>
      <span class="stat-value">${hammamStatus}</span>
    </div>
  `;

  updateDemoButtonUI();
  openModal('modal-profile');
}

// ============================================================
// ДЕМО РЕЖИМ (100% ШАНС УСПЕХА)
// ============================================================
let isDemoMode = false;

function toggleDemoMode() {
  isDemoMode = !isDemoMode;
  updateDemoButtonUI();
  showToast(isDemoMode ? '🧪 Демо режим активирован' : '🧪 Демо режим отключен');
}

function updateDemoButtonUI() {
  const btn = document.getElementById('btn-toggle-demo');
  if (btn) {
    btn.textContent = isDemoMode ? '🧪 Демо: ВКЛ' : '🧪 Демо: ВЫКЛ';
    if (isDemoMode) {
      btn.classList.add('active');
    } else {
      btn.classList.remove('active');
    }
  }
}

// ============================================================
// СБРОС ПРОГРЕССА / УДАЛЕНИЕ АККАУНТА
// ============================================================
function resetAccount() {
  const confirmed = confirm('Вы уверены, что хотите удалить аккаунт и сбросить весь прогресс? Это действие необратимо!');
  if (!confirmed) return;

  localStorage.removeItem(SAVE_KEY);
  playerState = JSON.parse(JSON.stringify(DEFAULT_STATE));
  savePlayerState();

  // Сбрасываем выбранные слоты
  selectedInstanceId = null;
  selectedTargetClipId = null;

  renderAll();
  closeModal('modal-profile');
  showToast('🗑️ Прогресс успешно сброшен!');
}

// ============================================================
// ВСПОМОГАТЕЛЬНЫЕ UI-ФУНКЦИИ
// ============================================================
function openModal(id) {
  document.getElementById(id).classList.remove('hidden');
}
function closeModal(id) {
  document.getElementById(id).classList.add('hidden');
  // Останавливаем видео в превью
  if (id === 'modal-clip') {
    const videos = document.querySelectorAll('#clip-preview-content video');
    videos.forEach(v => { v.pause(); v.src = ''; });
  }
}
function closeResultModal() {
  closeModal('modal-result');
}

function showError(msg) {
  document.getElementById('error-message').textContent = msg;
  document.getElementById('error-screen').classList.remove('hidden');
}

let toastTimer = null;
function showToast(msg) {
  const toast = document.getElementById('toast') || createToastEl();
  toast.textContent = msg;
  toast.classList.add('show');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.classList.remove('show'); }, 2500);
}
function createToastEl() {
  const el = document.createElement('div');
  el.id = 'toast';
  document.body.appendChild(el);
  return el;
}

function formatNumber(n) {
  return n.toLocaleString('ru-RU');
}

// ============================================================
// ACHIEVEMENTS SYSTEM
// ============================================================
//
// ЭТА СЕКЦИЯ ЗАРЕЗЕРВИРОВАНА ДЛЯ СИСТЕМЫ ДОСТИЖЕНИЙ.
// НЕ УДАЛЯТЬ. НЕ ПЕРЕНОСИТЬ В ДРУГИЕ ФАЙЛЫ БЕЗ НЕОБХОДИМОСТИ.
//
// -------------------------------------------------------------
// КАК ХРАНЯТСЯ ДОСТИЖЕНИЯ:
// -------------------------------------------------------------
// playerState.achievements — массив строк (ID полученных достижений).
// Пример: ['first_buy', 'first_upgrade', 'got_burmalda']
//
// Список ВСЕХ возможных достижений (с условиями) хранится в
// константе ACHIEVEMENTS_DEFINITIONS (описана ниже).
//
// -------------------------------------------------------------
// КАК ВЫГЛЯДИТ ОБЪЕКТ ДОСТИЖЕНИЯ В DEFINITIONS:
// -------------------------------------------------------------
// {
//   id: 'first_buy',                    // уникальный ID
//   name: 'Первая покупка',             // отображаемое название
//   description: 'Купи свой первый футаж', // описание
//   icon: '🛒',                         // иконка
//   check: (state) => state.statistics.totalBought >= 1  // функция-условие
// }
//
// -------------------------------------------------------------
// КАК ДОБАВИТЬ НОВОЕ ДОСТИЖЕНИЕ:
// -------------------------------------------------------------
// 1. Добавь объект в массив ACHIEVEMENTS_DEFINITIONS ниже.
// 2. Придумай уникальный id (строка, без пробелов).
// 3. Напиши функцию check(state) которая возвращает true/false.
// 4. Вызывать checkAchievements() уже есть во всех нужных местах.
//    Ничего больше делать не нужно.
//
// -------------------------------------------------------------
// КАК ПРОВЕРЯТЬ УСЛОВИЯ (checkAchievements):
// -------------------------------------------------------------
// Вызывай checkAchievements() после каждого значимого действия:
//   - после покупки (handleBuy)
//   - после продажи (handleSell)
//   - после апгрейда (handleUpgradeSuccess, handleUpgradeFail)
//   - после клика кликера (handleClicker)
//   - при получении Хаммама
//
// checkAchievements() перебирает все ACHIEVEMENTS_DEFINITIONS,
// проверяет условие check(playerState) для каждого,
// и если условие выполнено и достижение ещё не получено —
// вызывает awardAchievement(id).
//
// -------------------------------------------------------------
// КАК ВЫДАВАТЬ ДОСТИЖЕНИЕ (awardAchievement):
// -------------------------------------------------------------
// function awardAchievement(id) {
//   if (playerState.achievements.includes(id)) return; // уже есть
//   playerState.achievements.push(id);
//   savePlayerState();
//   const def = ACHIEVEMENTS_DEFINITIONS.find(a => a.id === id);
//   showToast(`🏆 Достижение: ${def.name}`);
//   // При желании — показать отдельный красивый попап
// }
//
// -------------------------------------------------------------
// КАК ИЗБЕЖАТЬ ДУБЛИРОВАНИЯ:
// -------------------------------------------------------------
// Всегда проверяй перед выдачей:
//   if (playerState.achievements.includes(id)) return;
//
// Это гарантирует, что одно достижение нельзя получить дважды.
//
// -------------------------------------------------------------
// КАК ОТОБРАЖАТЬ ПРОГРЕСС:
// -------------------------------------------------------------
// В модальном окне достижений перебирай ACHIEVEMENTS_DEFINITIONS.
// Для каждого проверяй: есть ли его id в playerState.achievements.
// Если да — показывай как "получено" (подсвечено).
// Если нет — показывай как "заблокировано" (серый фон).
// Для числовых прогрессов можно добавить поле `progress` в definition.
//
// -------------------------------------------------------------
// КАК НЕ СЛОМАТЬ СУЩЕСТВУЮЩИЙ ИНВЕНТАРЬ:
// -------------------------------------------------------------
// playerState.achievements — это отдельный массив, никак не
// связанный с inventory. Добавление достижений не затрагивает
// другие поля состояния. deepMergeWithDefault гарантирует, что
// если поле achievements отсутствует в старом сохранении,
// оно создастся как [] автоматически.
//
// -------------------------------------------------------------
// ПРИМЕР СТРУКТУРЫ ACHIEVEMENTS_DEFINITIONS (раскомментировать когда надо):
// -------------------------------------------------------------
//
// const ACHIEVEMENTS_DEFINITIONS = [
//   {
//     id: 'first_buy',
//     name: 'Шоппинг начался',
//     description: 'Купи свой первый футаж',
//     icon: '🛒',
//     check: (s) => s.statistics.totalBought >= 1
//   },
//   {
//     id: 'first_upgrade',
//     name: 'Первый раз всегда страшно',
//     description: 'Проведи свой первый апгрейд',
//     icon: '🔄',
//     check: (s) => s.statistics.upgrades >= 1
//   },
//   {
//     id: 'first_success',
//     name: 'Повезло!',
//     description: 'Успешно апгрейдни футаж',
//     icon: '✅',
//     check: (s) => s.statistics.successfulUpgrades >= 1
//   },
//   {
//     id: 'got_burmalda',
//     name: 'Настоящий Бурмалдец',
//     description: 'Получи футаж редкости Бурмалда',
//     icon: '🔥',
//     check: (s) => s.statistics.burmaldasReceived >= 1
//   },
//   {
//     id: 'got_hammam',
//     name: 'ХАММАМ',
//     description: 'Получи легендарный Хаммам',
//     icon: '🏆',
//     check: (s) => s.statistics.hammamReceived
//   },
//   {
//     id: 'clicker_1000',
//     name: 'Кликер-боец',
//     description: 'Накликай дневной лимит',
//     icon: '💰',
//     check: (s) => s.dailyClickData.amount >= 1000
//   },
// ];
//
// function checkAchievements() {
//   ACHIEVEMENTS_DEFINITIONS.forEach(def => {
//     if (!playerState.achievements.includes(def.id) && def.check(playerState)) {
//       awardAchievement(def.id);
//     }
//   });
// }
//
// function awardAchievement(id) {
//   if (playerState.achievements.includes(id)) return;
//   playerState.achievements.push(id);
//   savePlayerState();
//   const def = ACHIEVEMENTS_DEFINITIONS.find(a => a.id === id);
//   if (def) showToast(`🏆 Достижение: ${def.name}`);
// }
//
// ============================================================
// END ACHIEVEMENTS SYSTEM
// ============================================================


// ============================================================
// ПРИВЯЗКА СОБЫТИЙ
// ============================================================
function bindEvents() {

  // ---- Переключатель темы ----
  const themeBtn = document.getElementById('btn-theme-toggle');
  if (themeBtn) themeBtn.addEventListener('click', toggleTheme);

  // ---- Кликер ----
  document.getElementById('btn-clicker').addEventListener('click', handleClicker);

  // ---- Кнопка апгрейда ----
  document.getElementById('btn-upgrade').addEventListener('click', performUpgrade);

  // ---- Табы инвентарь/рынок ----
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const tab = btn.dataset.tab;
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById(`tab-${tab}`).classList.add('active');
    });
  });

  // ---- Профиль ----
  document.getElementById('btn-profile').addEventListener('click', openProfile);
  document.getElementById('btn-save-name').addEventListener('click', () => {
    const val = document.getElementById('profile-name-input').value.trim();
    if (!val) return;
    playerState.playerName = val;
    savePlayerState();
    showToast('✅ Имя сохранено!');
  });
  document.getElementById('btn-reset-account').addEventListener('click', resetAccount);
  document.getElementById('btn-toggle-demo').addEventListener('click', toggleDemoMode);

  // ---- Достижения ----
  document.getElementById('btn-achievements').addEventListener('click', () => {
    openModal('modal-achievements');
  });

  // ---- Хаммам ритуал ----
  document.getElementById('btn-open-hammam').addEventListener('click', openHammamModal);
  document.getElementById('btn-close-hammam-corner').addEventListener('click', closeHammamModal);
  document.getElementById('btn-confirm-hammam').addEventListener('click', performHammamUpgrade);

  // ---- Бургер-меню (мобилки) ----
  const burgerBtn = document.getElementById('btn-burger');
  const headerActions = document.getElementById('header-actions');

  if (burgerBtn && headerActions) {
    burgerBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      burgerBtn.classList.toggle('active');
      headerActions.classList.toggle('open');
    });

    // Закрываем бургер при клике на любую кнопку внутри него
    headerActions.querySelectorAll('.btn-header').forEach(btn => {
      btn.addEventListener('click', () => {
        burgerBtn.classList.remove('active');
        headerActions.classList.remove('open');
      });
    });

    // Закрываем бургер при клике вне его
    document.addEventListener('click', (e) => {
      if (!headerActions.contains(e.target) && !burgerBtn.contains(e.target)) {
        burgerBtn.classList.remove('active');
        headerActions.classList.remove('open');
      }
    });
  }

  // ---- Закрытие модалок по клику на фон ----
  document.querySelectorAll('.modal').forEach(modal => {
    modal.addEventListener('click', (e) => {
      if (e.target === modal) {
        // Не закрываем modal-result и modal-hammam во время спина
        if (modal.id === 'modal-hammam') {
          closeHammamModal();
        } else if (modal.id !== 'modal-result') {
          closeModal(modal.id);
        }
      }
    });
  });
}

// ============================================================
// МОДАЛКА РЕЗУЛЬТАТА АПГРЕЙДА
// ============================================================
function showResultModal(isSuccess, sourceClip, winClip, targetRarity) {
  const iconEl = document.getElementById('result-icon');
  const titleEl = document.getElementById('result-title');
  const descEl = document.getElementById('result-desc');

  const targetLabel = RARITY_CONFIG[targetRarity]?.label || targetRarity;

  if (isSuccess) {
    iconEl.textContent = targetRarity === 'hammam' ? '🏆' : '🎉';
    titleEl.textContent = targetRarity === 'hammam' ? 'ХАММАМ!!!' : 'УСПЕХ!';
    titleEl.style.color = 'var(--ink)';

    if (winClip) {
      descEl.innerHTML = `
        Ты получил <strong style="color:var(--ink);text-decoration:underline;">${winClip.name}</strong><br/>
        <div style="margin-top:0.6rem;"><span class="rarity-${targetRarity}" style="font-weight:800;font-size:0.8rem;padding:0.25rem 0.65rem;border-radius:999px;border:1.5px solid var(--ink);">${targetLabel}</span></div>
        ${targetRarity === 'hammam' ? '<div style="margin-top:0.6rem;font-weight:900;">🔥 ВЕЛИЧАЙШИЙ УЛОВ! ТЫ ПРОШЕЛ ИГРУ! 🔥</div>' : ''}
      `;
    } else {
      descEl.innerHTML = `
        Успешный апгрейд до <strong style="color:var(--ink);">${targetLabel}</strong>!<br/>
        <span style="color:#64748B;font-size:0.85rem">(клипов этой редкости нет в mell.json)</span>
      `;
    }
  } else {
    iconEl.textContent = '💀';
    titleEl.textContent = 'ПРОВАЛ';
    titleEl.style.color = 'var(--ink)';
    descEl.innerHTML = `
      <strong>${sourceClip.name}</strong> навсегда утерян...<br/>
      <div style="margin-top:0.4rem;">Попытка получить <span class="rarity-${targetRarity}" style="font-weight:800;font-size:0.75rem;padding:0.2rem 0.5rem;border-radius:999px;border:1.5px solid var(--ink);">${targetLabel}</span> не удалась.</div>
    `;
  }

  openModal('modal-result');
}

// ============================================================
// РИТУАЛ УЛУЧШЕНИЯ ХАММАМА (СПЕЦИАЛЬНАЯ МЕХАНИКА)
// ============================================================
let isHammamSpinning = false;

function openHammamModal() {
  if (isHammamSpinning) return;

  const prepView = document.getElementById('hammam-prep-view');
  const wheelView = document.getElementById('hammam-wheel-view');
  const resultView = document.getElementById('hammam-result-view');
  const confirmBtn = document.getElementById('btn-confirm-hammam');
  const hintText = document.getElementById('hammam-hint-text');
  const closeCorner = document.getElementById('btn-close-hammam-corner');

  if (closeCorner) closeCorner.style.display = 'flex';
  prepView.classList.remove('hidden');
  wheelView.classList.add('hidden');
  resultView.classList.add('hidden');

  // Подсчитываем сколько экземпляров каждой Супер Дупер Бурмалды есть в инвентаре
  const countA = playerState.inventory.filter(i => i.clipId === 'super_burmalda_aaaaaa').length;
  const countB = playerState.inventory.filter(i => i.clipId === 'super_burmalda_bem_bem_bem').length;
  const countK = playerState.inventory.filter(i => i.clipId === 'super_burmalda_kulturno_ne_poluchitsya').length;

  const updateCardUI = (cardId, statusId, count) => {
    const cardEl = document.getElementById(cardId);
    const statusEl = document.getElementById(statusId);
    if (!cardEl || !statusEl) return;

    const isMobile = window.innerWidth <= 640;
    if (count > 0) {
      cardEl.classList.add('owned');
      cardEl.classList.remove('missing');
      statusEl.className = 'hammam-card-status status-owned';
      statusEl.textContent = isMobile ? `✅ x${count}` : `✅ В наличии (x${count})`;
    } else {
      cardEl.classList.remove('owned');
      cardEl.classList.add('missing');
      statusEl.className = 'hammam-card-status status-missing';
      statusEl.textContent = isMobile ? '❌ Нет' : '❌ Нет в наличии';
    }
  };

  updateCardUI('h-card-aaaaaa', 'h-status-aaaaaa', countA);
  updateCardUI('h-card-bem_bem_bem', 'h-status-bem_bem_bem', countB);
  updateCardUI('h-card-kulturno_ne_poluchitsya', 'h-status-kulturno_ne_poluchitsya', countK);

  if (playerState.statistics.hammamReceived) {
    confirmBtn.disabled = true;
    confirmBtn.textContent = '👑 ХАММАМ УЖЕ ПОЛУЧЕН!';
    hintText.textContent = 'Вы уже открыли священный Хаммам и прошли игру!';
  } else if (countA > 0 && countB > 0 && countK > 0) {
    confirmBtn.disabled = false;
    confirmBtn.textContent = '⚡ ПОДТВЕРДИТЬ УЛУЧШЕНИЕ ХАММАМА ⚡';
    hintText.textContent = 'Шанс успеха: 50%. При неудаче все 3 футажа сгорают.';
  } else {
    confirmBtn.disabled = true;
    confirmBtn.textContent = 'ПОДТВЕРДИТЬ УЛУЧШЕНИЕ ХАММАМА';
    hintText.textContent = 'Соберите все 3 Супер Дупер Бурмалды в инвентаре, чтобы начать ритуал!';
  }

  // Запуск видео Меллстроя по бокам
  document.querySelectorAll('.hammam-dancer-video').forEach(v => {
    v.play().catch(() => {});
  });

  openModal('modal-hammam');
}

function closeHammamModal() {
  if (isHammamSpinning) return;
  document.querySelectorAll('.hammam-dancer-video').forEach(v => {
    v.pause();
  });
  closeModal('modal-hammam');
}

function performHammamUpgrade() {
  if (isHammamSpinning) return;
  if (playerState.statistics.hammamReceived) return;

  const countA = playerState.inventory.filter(i => i.clipId === 'super_burmalda_aaaaaa').length;
  const countB = playerState.inventory.filter(i => i.clipId === 'super_burmalda_bem_bem_bem').length;
  const countK = playerState.inventory.filter(i => i.clipId === 'super_burmalda_kulturno_ne_poluchitsya').length;

  if (countA === 0 || countB === 0 || countK === 0) {
    showToast('⚠️ У вас нет всех 3 необходимых футажей!');
    return;
  }

  isHammamSpinning = true;

  const prepView = document.getElementById('hammam-prep-view');
  const wheelView = document.getElementById('hammam-wheel-view');
  const resultView = document.getElementById('hammam-result-view');
  const closeCorner = document.getElementById('btn-close-hammam-corner');

  if (closeCorner) closeCorner.style.display = 'none';
  prepView.classList.add('hidden');
  wheelView.classList.remove('hidden');
  resultView.classList.add('hidden');

  // Фиксированный шанс 50% (или 100% в Демо Режиме)
  const isWin = isDemoMode || (Math.random() < 0.5);

  // 0 - 180 град = Зеленая зона успеха, 180 - 360 град = Красная зона провала
  const targetDeg = isWin
    ? (15 + Math.random() * 150)
    : (195 + Math.random() * 150);

  const fullSpins = 6;
  const finalAngle = fullSpins * 360 + targetDeg;

  const spinner = document.getElementById('hammam-spinner');

  spinWheel(spinner, finalAngle, 4000, () => {
    onHammamFinish(isWin);
  });
}

function onHammamFinish(isWin) {
  isHammamSpinning = false;
  const closeCorner = document.getElementById('btn-close-hammam-corner');
  if (closeCorner) closeCorner.style.display = 'flex';

  // Удаляем по 1 экземпляру каждой из 3 Супер Дупер Бурмалд
  const idxA = playerState.inventory.findIndex(i => i.clipId === 'super_burmalda_aaaaaa');
  if (idxA !== -1) playerState.inventory.splice(idxA, 1);
  const idxB = playerState.inventory.findIndex(i => i.clipId === 'super_burmalda_bem_bem_bem');
  if (idxB !== -1) playerState.inventory.splice(idxB, 1);
  const idxK = playerState.inventory.findIndex(i => i.clipId === 'super_burmalda_kulturno_ne_poluchitsya');
  if (idxK !== -1) playerState.inventory.splice(idxK, 1);

  playerState.statistics.upgrades++;

  const wheelView = document.getElementById('hammam-wheel-view');
  const resultView = document.getElementById('hammam-result-view');
  const resultContent = document.getElementById('hammam-result-content');

  wheelView.classList.add('hidden');
  resultView.classList.remove('hidden');

  if (isWin) {
    playerState.statistics.successfulUpgrades++;
    playerState.statistics.hammamReceived = true;
    playerState.inventory.push({
      instanceId: generateInstanceId(),
      clipId: 'hammam_final'
    });

    savePlayerState();
    renderAll();

    resultContent.innerHTML = `
      <div class="hammam-result-box">
        <div class="hammam-result-title win">👑 ХАММАМ ВАШ!</div>
        <div class="hammam-result-desc">Поздравляем! Игра пройдена!</div>
        <div class="hammam-result-video-preview">
          <video src="хаммам.mp4" autoplay loop muted playsinline></video>
        </div>
        <button class="btn-giant-hammam" id="btn-hammam-win-close">🏆 ЗАБРАТЬ ХАММАМ</button>
      </div>
    `;

    document.getElementById('btn-hammam-win-close').addEventListener('click', closeHammamModal);
  } else {
    playerState.statistics.failedUpgrades++;

    savePlayerState();
    renderAll();

    resultContent.innerHTML = `
      <div class="hammam-result-box">
        <div class="hammam-result-title fail">💀 НЕУДАЧА</div>
        <div class="hammam-result-desc">3 кадра Супер Дупер Бурмалды сгорели.</div>
        <button class="btn-giant-hammam" style="background: var(--pastel-pink); color: #DC2626;" id="btn-hammam-retry">🔄 ПОПРОБОВАТЬ СНОВА</button>
        <button class="btn-small" style="margin-top:0.5rem" id="btn-hammam-fail-close">Закрыть</button>
      </div>
    `;

    document.getElementById('btn-hammam-retry').addEventListener('click', openHammamModal);
    document.getElementById('btn-hammam-fail-close').addEventListener('click', closeHammamModal);
  }
}

// ============================================================
// СТАРТ
// ============================================================
document.addEventListener('DOMContentLoaded', init);
