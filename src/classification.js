import { isReturnedTransfer } from './settlement.js';
export const CLASSIFIER_VERSION = 5;
// Keep existing category names so saved user classifications remain valid.
export const CATEGORIES = ['餐饮', '购物', '交通', '居住', '日用', '医疗', '娱乐', '教育', '通讯', '旅行', '运动', '宠物', '人情', '保险', '政务服务', '金融费用', '其他已知消费', '待分类'];

const goodsRules = [
  ['餐饮', /咖啡|茶饮|奶茶|餐饮|早餐|午餐|晚餐|外卖|食堂|饭堂|鲜食|面包|蛋糕|汉堡|披萨|火锅|拉面|米线|快餐|小吃|饮品|餐费|牛肉面|牛肉汤|羊肉汤|炸鸡|炒鸡|鸭脖|烧烤|烤串|串串|零食|便当|饺子|包子|卤子面|大油边|鲜肉大串/],
  ['交通', /地铁|公交|乘车|打车|网约车|出租车|高铁|火车票|铁路客票|停车|车位费|加油|充电桩|充电站|通行费|高速费|机票|航空客票|骑行|单车|租车|洗车|汽车维修|汽车保养|汽车贴膜/],
  ['居住', /房租|租金|物业费|水费|电费|燃气费|天然气费|供暖费|取暖费|房屋维修|装修材料|瓷砖|建材/],
  ['医疗', /挂号|诊疗|门诊|住院|医药|药品|体检|牙科|口腔治疗|医疗/],
  ['教育', /学费|课程|培训|教材|教辅|图书|书籍|考试费|学习资料/],
  ['通讯', /话费|流量包|宽带费|通信费|通讯费|手机套餐|服务器|云主机|域名|软件订阅|软件会员|软件|API服务/i],
  ['旅行', /酒店|宾馆|民宿|住宿费|客房|旅游团|旅行团/],
  ['运动', /健身|瑜伽|游泳|羽毛球|篮球场|足球场|网球|运动课程|滑雪/],
  ['宠物', /猫粮|狗粮|宠物|猫砂|犬粮/],
  ['娱乐', /电影票|影院|游戏充值|游戏点券|王者荣耀.*点券|Q币|景区门票|演唱会|音乐会员|视频会员|爱奇艺会员|腾讯视频会员|网易云会员|优酷会员/i],
  ['日用', /生活用品|日用品|卫生纸|纸巾|洗衣液|洗发水|牙膏|保洁|理发|美发|快递费|邮寄费|邮费|到付投递|洗衣服务|零钱打水|直饮水|饮用水|桶装水|天天一泉/],
  ['购物', /服装|衣服|T恤|衬衫|裤子|裙子|鞋子|运动鞋|耳机|数码|家电|手机壳|护肤|化妆品|家具|玩具|鲜花|买手机|购买手机/],
  ['金融费用', /手续费|服务手续费|借款利息|贷款利息|信用卡年费/],
  ['保险', /保险费|意外伤害保险|意外险|医疗保险|商业保险|保险保费/],
  ['政务服务', /(?:居民身份证|身份证|护照|驾驶证|行驶证|证件).*工本费|证件办理费|车管.*支付/],
  ['人情', /父亲节快乐|母亲节快乐|生日礼物|结婚礼金|婚礼礼金|随礼|份子钱/]
];
const merchantRules = [
  ['餐饮', /瑞幸|luckin\s*coffee|星巴克|starbucks|肯德基|麦当劳|汉堡王|必胜客|海底捞|蜜雪冰城|喜茶|奈雪|霸王茶姬|茶百道|古茗|沪上阿姨|华莱士|沙县|拉面|餐厅|饭店|餐饮|咖啡|茶饮|奶茶|面包|美团外卖|饿了么|鲜食|食堂|早餐|牛肉面|牛肉汤|羊肉汤|炸鸡|炒鸡|鸭脖|烧烤|烤串|串串|零食|面馆|包子|饺子|卤子面|大油边|鲜肉大串|盖饭|盖面|烤鸡|肉夹馍/i],
  ['交通', /滴滴|嘀嗒出行|曹操出行|打车|高铁|火车|铁路|哈啰|青桔|美团单车|12306|地铁|公交|停车|中国石化|中国石油|加油站|充电站|特来电|智充|航空公司|租车|汽车维修|汽车保养|汽车贴膜/],
  ['居住', /物业|水务|供水|供电|国家电网|南方电网|燃气|自如|建材|瓷砖|装修/],
  ['日用', /超市|便利店|沃尔玛|永辉|盒马|大润发|山姆|罗森|全家|7-ELEVEN|美宜佳|顺丰|中通快递|圆通快递|邮政.*EMS|邮政速递|菜鸟驿站|理发|美发|天天一泉|智能货柜|自动售货|趣拿/i],
  ['医疗', /医院|药房|药店|诊所|同仁堂|大参林|益丰|老百姓大药房|海王星辰/],
  ['教育', /书店|新华书店|学校|培训|学而思|新东方/],
  ['通讯', /中国移动|中国联通|中国电信|中国广电/],
  ['旅行', /酒店|宾馆|民宿|全季|汉庭|如家|亚朵|锦江之星/],
  ['运动', /健身|瑜伽|游泳馆|羽毛球馆|迪卡侬|滑雪/],
  ['宠物', /宠物|动物医院/],
  ['娱乐', /影院|电影院|万达影城|横店影城|游戏|景区|游乐园|KTV|网易云音乐|QQ音乐|酷狗音乐|酷我音乐/i],
  ['购物', /优衣库|无印良品|名创优品|宜家|耐克|阿迪达斯|安踏|李宁|特步|三福|屈臣氏|丝芙兰/]
];
const meaningful = value => {
  const text = String(value ?? '').trim();
  return !text || /^(\/|\-|商品|商品详情|商户消费|扫码支付|收款|付款|消费|订单|微信支付)$/i.test(text) ? '' : text;
};
const matchRules = (rules, text) => [...new Set(rules.filter(([, pattern]) => pattern.test(text)).map(([category]) => category))];

const sourceCategories = {
  餐饮美食: '餐饮', 交通出行: '交通', 爱车养车: '交通', 住房物业: '居住', 家居家装: '居住',
  日用百货: '日用', 美容美发: '日用', 生活服务: '日用', 医疗健康: '医疗', 教育培训: '教育',
  文化休闲: '娱乐', 运动户外: '运动', 酒店旅游: '旅行', 服饰装扮: '购物', 数码电器: '购物',
  母婴亲子: '购物', 宠物: '宠物', 保险: '保险', 公共服务: '政务服务'
};
export const isTransfer = record => /转账|红包|亲属卡|群收款/.test(record.type ?? '');
export const hasUncertainPurpose = record => /押金|保证金|定金|借款|借钱|还款|还钱|代付|垫付|报销|退款|退还|退费|销户|清退/.test(`${record.item ?? ''} ${record.note ?? ''}`);

const recognized = (category, reason) => ({ category, reason: `系统识别：${reason}；可修改` });

export function suggestCategory(record) {
  if (hasUncertainPurpose(record)) return { category: '待分类', reason: '涉及押金、借还款或退费等，请先核对性质' };
  const item = meaningful(record.item);
  let itemHits = matchRules(goodsRules, `${item} ${meaningful(record.note)}`);
  if (itemHits.includes('运动') && itemHits.includes('教育') && !/学费|培训|教材|教辅|图书|书籍|考试费|学习资料/.test(item)) {
    // "健身课程" has a precise purpose; the generic word 课程 adds no second purpose.
    itemHits = itemHits.filter(category => category !== '教育');
  }
  if (itemHits.length === 1) return recognized(itemHits[0], '商品或备注用途');
  const sourceCategory = record.source === '支付宝' ? sourceCategories[record.sourceCategory] : null;
  if (itemHits.length > 1 && sourceCategory && itemHits.includes(sourceCategory)) return recognized(sourceCategory, '用途线索结合支付宝原分类');
  if (itemHits.length > 1) return { category: '待分类', reason: '商品涉及多个类别，请逐笔核对' };
  const merchantHits = matchRules(merchantRules, meaningful(record.counterparty));
  // 宠物医院 is a pet service, rather than the owner's medical expense.
  if (/宠物|动物医院/.test(record.counterparty ?? '')) return recognized('宠物', '宠物服务商户');
  if (merchantHits.length === 1) return recognized(merchantHits[0], '交易对象商户场景');
  if (sourceCategory) return recognized(sourceCategory, `支付宝原分类「${record.sourceCategory}」`);
  // A marketplace proves only broad retail consumption, not an individual product.
  if (!isTransfer(record) && /拼多多|淘宝|天猫|京东/.test(record.counterparty ?? '')) return recognized('购物', '综合购物平台，仅归一级购物');
  if (isTransfer(record)) return { category: '待分类', reason: '缺少明确转账用途，可按交易对象统一处理' };
  return { category: '待分类', reason: merchantHits.length > 1 ? '商户线索冲突' : '缺少明确用途；综合平台不按整个平台归类' };
}

export const normalizedText = value => String(value ?? '').normalize('NFKC').replace(/\s+/g, '').toLowerCase();
export const isCategoryConfirmed = record => Boolean(record.categoryConfirmed || /^用户/.test(record.categoryReason ?? ''));
export const isBroadMerchant = record => /淘宝|天猫|京东|拼多多|美团(?!外卖|单车)|抖音|快手|平台商户|智能货柜|自动售货|财付通/.test(record.counterparty ?? '');
export const canMatchDescription = value => {
  const text = normalizedText(value).replace(/^(?:转账备注|收款方备注)[:：]?/, '');
  if (/^(?:微信转账|转账|红包|资金往来)$/.test(text)) return false;
  return Boolean(meaningful(value)) && !/^(?:先(?:用|购|乘车|充)(?:后)?(?:付|付款|付费)|订单付款|购买商品|购买物品|二维码收款|扫码收款|(?:收款方备注[:：]?)?二维码收款|支付订单|微信支付订单|订单支付)$/.test(text);
};

export function relatedRecords(records, seed, match = 'merchant') {
  if (match === 'single') return [seed];
  const field = match === 'item' ? 'item' : 'counterparty';
  if (field === 'item' && !canMatchDescription(seed.item)) return [seed];
  const value = normalizedText(seed[field]);
  if (!value || value === '/') return [seed];
  return records.filter(record => !record.deleted && !isReturnedTransfer(record) && record.source === seed.source && normalizedText(record[field]) === value &&
    (field !== 'counterparty' || (record.counterpartyAccount ?? '') === (seed.counterpartyAccount ?? '') && record.direction === seed.direction) &&
    (match !== 'transfer' || isTransfer(record)) &&
    ['expense', 'uncertain'].includes(record.natureOverride ?? record.kind));
}

export function classificationGroups(records, includeRecognized = false) {
  const groups = new Map();
  for (const record of records) {
    if (record.deleted || isReturnedTransfer(record) || !['expense', 'uncertain'].includes(record.natureOverride ?? record.kind) || isCategoryConfirmed(record)) continue;
    if (!includeRecognized && (record.natureOverride ?? record.kind) === 'expense' && record.category && record.category !== '待分类') continue;
    const key = `${record.source}:${normalizedText(record.counterparty) || record.id}:${record.counterpartyAccount ?? ''}:${record.direction}`;
    if (!groups.has(key)) groups.set(key, { seed: record, records: [], total: 0 });
    const group = groups.get(key);
    group.records.push(record);
    group.total += record.amountCents;
  }
  return [...groups.values()].sort((a, b) => b.total - a.total);
}
