'use strict';

// Deterministic demo agents. Each version is an ordered list of rules: the first
// rule whose pattern matches the caller's words decides the intent. There is no
// model, clock or randomness here, so the same transcript always gives the same
// result and any difference between two runs comes from the agent version.

const ORDER_TOOLS = {
  order_status: 'lookup_order',
  provide_order_id: 'lookup_order',
  cancel_order: 'cancel_order',
  refund_request: 'create_refund',
};

const SIMPLE_TOOLS = {
  book_appointment: 'book_appointment',
  cancel_appointment: 'cancel_appointment',
  reset_password: 'send_password_reset',
  billing_question: 'lookup_invoice',
  speak_to_human: 'transfer_to_human',
};

const DIGIT_WORDS = {
  zero: '0', oh: '0', one: '1', two: '2', three: '3', four: '4',
  five: '5', six: '6', seven: '7', eight: '8', nine: '9',
};

function findTypedOrderId(text) {
  const match = text.match(/\b\d{5}\b/);
  return match ? match[0] : null;
}

// Speech-to-text often writes an order number as words: "seven seven oh one four".
function findSpokenOrderId(text) {
  let digits = '';
  for (const word of [...text.toLowerCase().split(/[^a-z]+/), '']) {
    if (word in DIGIT_WORDS) {
      digits += DIGIT_WORDS[word];
    } else {
      if (digits.length === 5) return digits;
      digits = '';
    }
  }
  return null;
}

const RULES = {
  goodbye: ['goodbye', /\b(bye|goodbye)\b/i],
  confirm: ['confirm', /^(yes|yeah|sure|go ahead)\b/i],
  human: ['speak_to_human', /\b(real person|human|manager|representative)\b/i],
  refund: ['refund_request', /\brefund\b/i],
  refundWide: ['refund_request', /\b(refund|money back)\b/i],
  cancelOrder: ['cancel_order', /\bcancel\b.*\border\b/i],
  cancelAny: ['cancel_order', /(?<!\bdon't want to )\bcancel\b/i],
  cancelAppointment: ['cancel_appointment', /\bcancel\b.*\b(appointment|visit)\b/i],
  bookAppointment: ['book_appointment', /\b(book|schedule)\b/i],
  password: ['reset_password', /\b(password|log in)\b/i],
  billing: ['billing_question', /\b(invoice|charged|bill)\b/i],
  orderStatus: ['order_status', /\b(where|track|status)\b.*\border\b|\border\b/i],
};

const AGENTS = [
  {
    version: '1.0.0',
    notes: 'Baseline: keyword rules and typed order numbers only.',
    spokenDigits: false,
    remembersOrder: false,
    rules: [
      RULES.goodbye, RULES.cancelAppointment, RULES.cancelOrder, RULES.refund,
      RULES.bookAppointment, RULES.password, RULES.billing, RULES.orderStatus,
      RULES.human, RULES.confirm,
    ],
  },
  {
    version: '1.1.0',
    notes: 'Understands spoken digits, remembers the order number, and puts requests for a person first.',
    spokenDigits: true,
    remembersOrder: true,
    rules: [
      RULES.human, RULES.goodbye, RULES.cancelAppointment, RULES.cancelOrder,
      RULES.refund, RULES.bookAppointment, RULES.password, RULES.billing,
      RULES.orderStatus, RULES.confirm,
    ],
  },
  {
    version: '1.2.0',
    notes: 'Handles "money back" and "don\'t want to cancel". Its broader cancel rule also catches appointments, a planted regression.',
    spokenDigits: true,
    remembersOrder: true,
    rules: [
      RULES.human, RULES.goodbye, RULES.cancelAny, RULES.cancelAppointment,
      RULES.refundWide, RULES.bookAppointment, RULES.password, RULES.billing,
      RULES.orderStatus, RULES.confirm,
    ],
  },
];

function listAgents() {
  return AGENTS.map(({ version, notes }) => ({ version, notes }));
}

function getAgent(version) {
  return AGENTS.find((agent) => agent.version === version) || null;
}

// Starts one call. The returned function takes caller turns in order and keeps
// only what that call has said so far.
function startCall(agent) {
  let rememberedOrderId = null;

  return function respond(text) {
    const spoken = agent.spokenDigits ? findSpokenOrderId(text) : null;
    const heardOrderId = findTypedOrderId(text) || spoken;
    if (heardOrderId) rememberedOrderId = heardOrderId;

    const rule = agent.rules.find(([, pattern]) => pattern.test(text));
    let intent = rule ? rule[0] : 'unknown';

    // A bare number with no other request is the caller answering a question.
    if (heardOrderId && (intent === 'unknown' || intent === 'confirm')) {
      intent = 'provide_order_id';
    }

    if (intent in ORDER_TOOLS) {
      const orderId = heardOrderId || (agent.remembersOrder ? rememberedOrderId : null);
      return orderId
        ? { intent, tool: ORDER_TOOLS[intent], args: { orderId } }
        : { intent, tool: 'ask_for_order_id', args: {} };
    }
    return { intent, tool: SIMPLE_TOOLS[intent] || null, args: {} };
  };
}

module.exports = { listAgents, getAgent, startCall, findSpokenOrderId };
