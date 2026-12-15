const normalized = value => String(value ?? '').normalize('NFKC').replace(/\s+/g, '').toLowerCase();
const FULL_RETURN = /已全额退款|对方已退还|已全额退还|已全额退回/;
export const isRefundEntry = record => /(?:-退款|—退款)$|^退款$/.test(record.type ?? '') || record.status === '退款成功' ||
  record.direction === '收入' && /退款|退还|退费|销户.*清退|余额退回/.test(`${record.item ?? ''} ${record.note ?? ''}`);
export const isReturnedTransfer = record => /转账|红包|亲属卡/.test(record.type ?? '') && !isRefundEntry(record) && FULL_RETURN.test(record.status ?? '');

export function declaredRefund(record) {
  if (record.direction !== '支出' || isRefundEntry(record)) return 0;
  if (FULL_RETURN.test(record.status ?? '')) return record.amountCents;
  const match = String(record.status ?? '').match(/已退款\s*[（(]?\s*[¥￥]?\s*(\d+(?:\.\d{1,2})?)/);
  if (!match) return 0;
  const [whole, fraction = ''] = match[1].split('.');
  return Math.min(record.amountCents, Number(whole) * 100 + Number((fraction + '00').slice(0, 2)));
}

export function sameRefundParty(payment, incoming) {
  const name = normalized(payment.counterparty);
  if (!name || /^(?:\/|-|零钱|未知交易对方|未知|微信支付|支付宝)$/.test(name) || name !== normalized(incoming.counterparty)) return false;
  const first = normalized(payment.counterpartyAccount), second = normalized(incoming.counterpartyAccount);
  return !first || !second || first === second;
}

export function canLinkRefund(payment, incoming) {
  if (incoming?.manualRefundLink === payment?.id && canManuallyLinkRefund(payment, incoming)) return true;
  return Boolean(payment && incoming && !payment.deleted && !incoming.deleted && payment.id !== incoming.id &&
    (!payment.direction || payment.direction === '支出') &&
    (['expense', 'uncertain'].includes(payment.natureOverride ?? payment.kind) || isReturnedTransfer(payment)) &&
    (incoming.natureOverride ?? incoming.kind) === 'refund' && payment.time <= incoming.time &&
    payment.amountCents >= incoming.amountCents && Boolean(refundLinkEvidence(payment, incoming)));
}

export function canManuallyLinkRefund(payment, incoming) {
  return Boolean(payment && incoming && !payment.deleted && !incoming.deleted && payment.id !== incoming.id &&
    !payment.bankReference && !incoming.bankReference && payment.source === incoming.source &&
    payment.direction === '支出' && incoming.direction === '收入' &&
    ['expense', 'uncertain', 'returned', 'neutral'].includes(payment.natureOverride ?? payment.kind) &&
    (incoming.natureOverride ?? incoming.kind) === 'refund' && payment.time <= incoming.time &&
    incoming.amountCents > 0 && payment.amountCents >= incoming.amountCents);
}

export function refundParty(record, context) {
  const payment = context.find(item => item.id === record.mergedPaymentId);
  return canLinkRefund(payment, record) ? payment.counterparty : record.counterparty;
}

// Recommendations are deliberately broader than proven links. Confirmation is
// always explicit, and this score is never used by the statistics engine.
export function recommendedRefund(payment, incoming) {
  if (!canManuallyLinkRefund(payment, incoming)) return false;
  const days = (Date.parse(incoming.time.replace(' ', 'T')) - Date.parse(payment.time.replace(' ', 'T'))) / 86400000;
  return days <= 7 && (sameRefundParty(payment, incoming) ||
    payment.amountCents === incoming.amountCents && /红包|转账/.test(payment.type) && /红包|转账/.test(incoming.type));
}

const missingParty = value => !normalized(value) || /^(?:\/|-|未知交易对方|未知)$/.test(normalized(value));

export function refundLinkEvidence(payment, incoming) {
  if (!payment || !incoming) return '';
  if (incoming.manualRefundLink === payment.id && canManuallyLinkRefund(payment, incoming)) return '用户逐笔核对并手动确认的退款关系（来源对象字段保留）';
  if (sameRefundParty(payment, incoming)) return '同一交易对象，已提供的对方账号不冲突';
  // A narrowly scoped, reviewable fallback for WeChat's anonymised transfer-return row.
  // Amount or date alone never proves identity. Known but different parties never qualify.
  const description = normalized(payment.item).replace(/^转账备注[:：]?/, '');
  const account = normalized(payment.method);
  const gap = Date.parse(incoming.time.replace(' ', 'T')) - Date.parse(payment.time.replace(' ', 'T'));
  const firstAccount = normalized(payment.counterpartyAccount), secondAccount = normalized(incoming.counterpartyAccount);
  if (payment.source === '微信' && incoming.source === '微信' && payment.type === '转账' && incoming.type === '转账-退款' &&
      !missingParty(payment.counterparty) && missingParty(incoming.counterparty) &&
      (!firstAccount || !secondAccount || firstAccount === secondAccount) &&
      isReturnedTransfer(payment) && FULL_RETURN.test(incoming.status ?? '') &&
      payment.amountCents === incoming.amountCents && gap >= 0 && gap <= 3 * 86400000 &&
      description.length >= 4 && !/^(?:微信转账|转账|红包|资金往来|无备注|付款|收款|商品详情|商品)$/.test(description) &&
      normalized(payment.item) === normalized(incoming.item) && /银行.*卡\(\d{4}\)/.test(account) && account === normalized(incoming.method)) {
    return '退款行缺失对方；同一银行卡、有效转账备注、全额金额一致，三日内退回，原单与退回均明确全额退款。请人工核对确认';
  }
  return '';
}
