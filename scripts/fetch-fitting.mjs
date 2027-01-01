// 同步 starnook.ccslemon.com/fitting 的服装目录与图标，并生成中文显示名与稀有度标签
// 用法：node scripts/fetch-fitting.mjs
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'assets/user/fitting');
const ICONS = path.join(OUT, 'icons');
const BASE = 'https://starnook.ccslemon.com';
const CONCURRENCY = 20;

const SLOT_CN = {
  hair: '发型', hat: '头饰', top: '上衣', bottom: '下装', dress: '连体装', suit: '造型服',
  shoes: '鞋子', socks: '袜子', gloves: '手饰', hand: '手饰', back: '背部饰品',
  face: '面饰', ear: '配件', eyes: '瞳型', brows: '眉形',
};

const WORDS = [
  ['peach-blossom', '桃花'], ['sunny-orange', '暖橘'], ['honeybear', '蜜熊'], ['honey-bear', '蜜熊'],
  ['polka-dot', '波点'], ['color-block', '拼色'], ['palm-print', '棕榈印花'], ['argyle', '菱格'],
  ['stripe', '条纹'], ['plaid', '格纹'], ['check', '格纹'], ['floral', '碎花'], ['flower', '花朵'],
  ['starry', '星空'], ['star', '星星'], ['moon', '月亮'], ['cloud', '云朵'], ['heart', '爱心'],
  ['bow', '蝴蝶结'], ['ribbon', '缎带'], ['lace', '蕾丝'], ['ruffle', '荷叶边'], ['frill', '褶边'],
  ['denim', '牛仔'], ['knit', '针织'], ['linen', '亚麻'], ['velvet', '天鹅绒'], ['leather', '皮革'],
  ['wool', '羊毛'], ['cotton', '棉质'], ['canvas', '帆布'], ['suede', '麂皮'], ['silk', '丝绸'],
  ['tweed', '粗花呢'], ['corduroy', '灯芯绒'], ['fur', '毛绒'], ['feather', '羽毛'],
  ['turtleneck', '高领'], ['hoodie', '连帽卫衣'], ['sweater', '毛衣'], ['cardigan', '开衫'],
  ['jacket', '外套'], ['coat', '大衣'], ['trench', '风衣'], ['vest', '马甲'], ['shirt', '衬衫'],
  ['blouse', '衬衫'], ['tee', 'T 恤'], ['t-shirt', 'T 恤'], ['cami', '吊带'], ['tank', '背心'],
  ['sweatshirt', '卫衣'], ['pullover', '套头衫'], ['crop', '短款'], ['long-sleeve', '长袖'],
  ['short-sleeve', '短袖'], ['sleeveless', '无袖'], ['off-shoulder', '一字肩'], ['cape', '披肩'],
  ['suit', '套装'], ['uniform', '制服'], ['pajama', '睡衣'], ['swim', '泳装'], ['sweater-dress', '针织裙'],
  ['dress', '连衣裙'], ['one-piece', '连体装'], ['overalls', '背带裤'], ['jumpsuit', '连体裤'],
  ['skirt', '裙子'], ['pleated', '百褶'], ['mini', '短款'], ['maxi', '长款'], ['pants', '长裤'],
  ['trousers', '长裤'], ['shorts', '短裤'], ['jeans', '牛仔裤'], ['leggings', '打底裤'],
  ['bloomers', '灯笼裤'], ['culottes', '阔腿裤'], ['wide-leg', '阔腿'], ['slim', '修身'],
  ['hat', '帽子'], ['beret', '贝雷帽'], ['cap', '鸭舌帽'], ['visor', '遮阳帽'], ['bucket', '渔夫帽'],
  ['straw', '草帽'], ['beanie', '针织帽'], ['bonnet', '包头帽'], ['headband', '发箍'],
  ['hairpin', '发夹'], ['hairclip', '发夹'], ['bow-knot', '蝴蝶结'], ['veil', '头纱'],
  ['clogs', '洞洞鞋'], ['boots', '靴子'], ['boot', '靴子'], ['sneakers', '运动鞋'],
  ['high-tops', '高帮鞋'], ['loafers', '乐福鞋'], ['pumps', '皮鞋'], ['sandals', '凉鞋'],
  ['slippers', '拖鞋'], ['shoes', '鞋子'], ['socks', '袜子'], ['stockings', '长袜'],
  ['tights', '连裤袜'], ['gloves', '手套'], ['mittens', '连指手套'], ['bracelet', '手链'],
  ['backpack', '背包'], ['bag', '包包'], ['wings', '翅膀'], ['cape-back', '披风'],
  ['glasses', '眼镜'], ['sunglasses', '墨镜'], ['mask', '面罩'], ['earrings', '耳饰'],
  ['necklace', '项链'], ['scarf', '围巾'], ['umbrella', '雨伞'], ['hair', '发型'],
  ['buns', '双丸子头'], ['braids', '麻花辫'], ['braid', '辫子'], ['ponytail', '马尾'],
  ['bob', '波波头'], ['fringe', '刘海'], ['curly', '卷发'], ['wavy', '波浪'], ['straight', '直发'],
  ['short', '短'], ['medium', '中'], ['long', '长'], ['twin', '双'],
  ['eyes', '瞳型'], ['brows', '眉形'], ['round', '圆'], ['sharp', '锐'],
  ['white', '白色'], ['black', '黑色'], ['pink', '粉色'], ['blue', '蓝色'], ['navy', '藏蓝'],
  ['red', '红色'], ['yellow', '黄色'], ['green', '绿色'], ['mint', '薄荷绿'], ['purple', '紫色'],
  ['lavender', '香芋紫'], ['brown', '棕色'], ['beige', '米色'], ['cream', '奶油色'], ['ivory', '象牙白'],
  ['gray', '灰色'], ['grey', '灰色'], ['orange', '橘色'], ['coral', '珊瑚色'], ['peach', '蜜桃色'],
  ['gold', '金色'], ['silver', '银色'], ['khaki', '卡其色'], ['olive', '橄榄绿'], ['teal', '青绿色'],
  ['sky', '天蓝'], ['rose', '玫瑰色'], ['cherry', '樱桃红'], ['lemon', '柠檬黄'], ['coffee', '咖啡色'],
  ['classic', '经典'], ['vintage', '复古'], ['sweet', '甜美'], ['cool', '酷感'], ['casual', '休闲'],
  ['formal', '正式'], ['sporty', '运动'], ['cozy', '舒适'], ['cute', '可爱'], ['simple', '简约'],
  ['handcrafted', '手作'], ['handmade', '手作'], ['lucky', '幸运'], ['clover', '四叶草'],
  ['bazaar', '集市'], ['loomix', '织星'], ['nova', '新星'], ['sleek', '利落'], ['rugged', '粗犷'],
  ['waving', '挥手'], ['contour', '轮廓'], ['pointed', '尖顶'], ['fluffy', '蓬松'],
  ['puffy', '蓬松'], ['mushroom', '蘑菇'], ['bear', '小熊'], ['bunny', '兔子'], ['cat', '猫咪'],
  ['frog', '青蛙'], ['duck', '小鸭'], ['fish', '小鱼'], ['butterfly', '蝴蝶'], ['bee', '蜜蜂'],
  ['strawberry', '草莓'], ['cherry-blossom', '樱花'], ['jasmine', '栀子'], ['sunflower', '向日葵'],
  ['daisy', '雏菊'], ['rose-bud', '玫瑰'], ['leaf', '树叶'], ['palm', '棕榈'], ['snow', '雪'],
  ['winter', '冬日'], ['summer', '夏日'], ['spring', '春日'], ['autumn', '秋日'], ['christmas', '圣诞'],
  ['new-year', '新年'], ['holiday', '节日'], ['party', '派对'], ['beach', '海滩'], ['surf', '冲浪'],
  ['rain', '雨天'], ['night', '夜色'], ['day', '日常'], ['garden', '花园'], ['magic', '魔法'],
  ['starlight', '星光'], ['galaxy', '星河'], ['planet', '星球'], ['cosmic', '宇宙'],
  ['galactic', '银河'], ['astral', '星辉'], ['stellardream', '星梦'], ['dreambound', '梦萦'],
  ['dreamspark', '梦焰'], ['crimson', '绯红'], ['amber', '琥珀'], ['azure', '蔚蓝'],
  ['dark', '暗色'], ['boundless', '无垠'], ['sunny', '暖阳'], ['sunlit', '晴光'],
  ['sunseekers', '逐日'], ['sandfarer', '旅沙'], ['elegant', '优雅'], ['keen', '锐利'],
  ['feline', '猫系'], ['sylvan', '森语'], ['sproutling', '新芽'], ['melanosaur', '墨龙'],
  ['fire', '火焰'], ['hardy', '活力'], ['high', '高马尾'], ['pigtails', '双马尾'],
  ['curtains', '垂帘'], ['route', '旅途'], ['dot', '圆点'], ['spiky', '尖刺'],
  ['ripped', '破洞'], ['thin', '纤细'], ['droopy', '垂眼'], ['triangle', '三角'],
  ['messy', '凌乱'], ['sleepy', '慵懒'], ['dazed', '迷蒙'], ['dewy', '水润'],
  ['lucent', '透亮'], ['mummy', '木乃伊'], ['off', '随性'], ['sound', '音律'],
  ['explorers', '探险'], ['sanpaku', '三白眼'], ['yakgenuity', '巧思'], ['sleek', '利落'],
];

const NAME_HINTS = new Map();

const GENERIC_NOUNS = new Set(['帽子', '鞋子', '袜子', '手套', '发型', '瞳型', '眉形', '面饰', '头饰', '服饰', '上衣', '下装', '裙子', '长裤', '连衣裙', '连体装']);

function translatedName(slug, slot, setName) {
  if (setName && slug.startsWith(setName.id + '-')) return `${setName.cn}·${SLOT_CN[slot] || '服饰'}`;
  let rest = String(slug || '');
  const found = [];
  // 按词长降序匹配，避免短词先截断
  for (const [en, cn] of WORDS.sort((a, b) => b[0].length - a[0].length)) {
    if (!rest.includes(en)) continue;
    if (!found.includes(cn)) found.push(cn);
    rest = rest.split(en).join(' ');
  }
  const noise = ['the', 'of', 'with', 'and', 'for', 'in', 'a', 'an', 'set', 'style', 'wear', 'outfit', 'variant'];
  const left = rest.split(/[-_]+/).filter((w) => w && !noise.includes(w));
  const suffix = SLOT_CN[slot] || '服饰';
  const colorWords = found.filter((w) => /色$/.test(w));
  const otherWords = found.filter((w) => !/色$/.test(w) && w !== suffix);
  // 去掉泛化的类别词，保留更具体的款式词（如「拖鞋」优先于「鞋子」）
  const specific = otherWords.filter((w) => !GENERIC_NOUNS.has(w));
  const parts = [...colorWords, ...(specific.length ? specific : otherWords.filter((w) => w !== suffix))];
  if (!parts.length) return `${left[0] || slug}·${suffix}`;
  const head = parts.join('').slice(0, 10);
  return head.endsWith(suffix) || head.includes(suffix) ? head : `${head}${suffix}`;
}

function placeholderSvg(slot, cn) {
  const label = SLOT_CN[slot] || '服饰';
  const color = { hair: '#c89b6e', hat: '#f0b35e', top: '#8ab4e8', bottom: '#7fa9d6', dress: '#d79ad5', suit: '#e39c76', shoes: '#b88c64', socks: '#e6c8a0', gloves: '#d9b48a', back: '#9fc79c', face: '#e8c1b6', ear: '#f0c96e', eyes: '#7faee0', brows: '#a58364' }[slot] || '#dfc696';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 160 160"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${color}" stop-opacity=".26"/><stop offset="1" stop-color="${color}" stop-opacity=".62"/></linearGradient></defs><rect width="160" height="160" rx="26" fill="url(#g)"/><circle cx="80" cy="64" r="26" fill="${color}" opacity=".85"/><text x="80" y="124" text-anchor="middle" font-family="sans-serif" font-size="18" font-weight="700" fill="#5c4a32">${label}</text></svg>`;
}

async function download(url, dest) {
  const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  await fs.writeFile(dest, buf);
  return buf.length;
}

async function pool(items, worker, size = CONCURRENCY) {
  let i = 0;
  let done = 0;
  const runners = Array.from({ length: Math.min(size, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++;
      try { await worker(items[idx], idx); } catch (e) { console.warn('skip', items[idx], e.message); }
      done += 1;
      if (done % 100 === 0) console.log(`${done}/${items.length}`);
    }
  });
  await Promise.all(runners);
}

async function main() {
  await fs.mkdir(ICONS, { recursive: true });
  console.log('fetch catalog...');
  const cat = await fetch(`${BASE}/images/fitting/catalog.json`, { signal: AbortSignal.timeout(30000) }).then((r) => r.json());
  const codex = JSON.parse(await fs.readFile(path.join(ROOT, 'assets/user/codex.json'), 'utf8'));
  const rarityOf = codex.r || {};
  const imageNames = Object.keys(JSON.parse(await fs.readFile(path.join(ROOT, 'assets/user/item-images.json'), 'utf8')));

  const setNameById = new Map();
  const setIdByItem = new Map();
  for (const s of cat.sets || []) {
    const cn = s.name?.cn || s.name?.zh || s.name?.en || s.id;
    const rec = { id: s.id, cn };
    setNameById.set(s.id, rec);
    for (const id of s.items || []) setIdByItem.set(String(id), rec);
  }

  for (const t of cat.tabs || []) t.label = t.name?.cn || t.name?.zh || t.key;
  for (const s of cat.sets || []) s.label = s.name?.cn || s.name?.zh || s.name?.en || s.id;

  const items = cat.items || [];
  for (const it of items) {
    const set = setIdByItem.get(String(it.id)) || setNameById.get(String(it.slug || '').split('-').slice(0, 2).join('-'));
    it.cn = translatedName(it.slug, it.slot, set);
    it.setName = set?.cn || '';
    it.icon = `./assets/user/fitting/icons/${it.slug}.webp`;
    // 从本地图鉴稀有度库匹配同名服饰，便于试穿卡片沿用软件稀有度背景体系
    const rarity = rarityOf[it.cn] || rarityOf[it.setName] || 0;
    if (rarity) it.rarity = rarity;
    // 若中文译名与本地图片库存在近似条目，记录匹配到的物品名
    if (imageNames.includes(it.cn)) it.itemName = it.cn;
  }

  console.log(`download ${items.length} icons...`);
  let bytes = 0;
  await pool(items, async (it) => {
    const file = path.join(ICONS, `${it.slug}.webp`);
    try {
      await fs.access(file);
      return;
    } catch { /* download */ }
    bytes += await download(`${BASE}/images/ppg/clothing/${it.slug}.webp`, file);
  });
  // 部分染色变体 / 新服饰在图标库无对应 webp：优先回退母款图标，否则生成自绘占位图
  const byId = new Map(items.map((it) => [String(it.id), it]));
  const bySlug = new Map(items.map((it) => [it.slug, it]));
  let placeholders = 0;
  for (const it of items) {
    let file = path.join(ICONS, `${it.slug}.webp`);
    try { await fs.access(file); continue; } catch { /* fallback */ }
    const parent = (it.of && byId.get(String(it.of))) || null;
    if (parent) {
      try { await fs.access(path.join(ICONS, `${parent.slug}.webp`)); it.icon = `./assets/user/fitting/icons/${parent.slug}.webp`; continue; } catch { /* fallback */ }
    }
    const baseSlug = String(it.slug || '').replace(/^(white|black|pink|blue|red|yellow|green|mint|purple|brown|beige|cream|gray|grey|orange|coral|gold|silver|khaki|olive|sky|rose)-/, '');
    const base = bySlug.get(baseSlug);
    if (base) {
      try { await fs.access(path.join(ICONS, `${base.slug}.webp`)); it.icon = `./assets/user/fitting/icons/${base.slug}.webp`; continue; } catch { /* fallback */ }
    }
    file = path.join(ICONS, `${it.slug}.svg`);
    await fs.writeFile(file, placeholderSvg(it.slot, it.cn), 'utf8');
    it.icon = `./assets/user/fitting/icons/${it.slug}.svg`;
    placeholders += 1;
  }
  await fs.writeFile(path.join(OUT, 'catalog.json'), JSON.stringify(cat), 'utf8');
  console.log('done', { items: items.length, sets: (cat.sets || []).length, downloadedBytes: bytes });
}

main().catch((e) => { console.error(e); process.exit(1); });
