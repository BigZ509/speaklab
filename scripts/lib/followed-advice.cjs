// Made-up answers from someone who does exactly what Nia asked, one for each
// fix and drill in speechEngine/coaching/patterns.ts.
//
// `retry` holds [sentence, words per minute]. When the advice asks for one line
// only, the retry is that line only. `ai` gives the label a person would choose for
// a sentence our rules cannot read, by sentence number. It stands in for a good AI reply.
const TASK = ['Last year our team had to move our billing system to a new platform.', 140];
const I_CALLED = ['I called every customer on the list and asked what worried them most.', 140];
const I_DREW = ['Then I drew the whole migration as three simple steps for the sales team.', 140];
const WE_CALLED = ['We called every customer on the list and asked what worried them most.', 140];
const WE_DREW = ['Then we drew the whole migration as three simple steps for the sales team.', 140];
const RESULT = ['By the end, the sales team was teaching the new process to every other group.', 140];

const slowly = ([text]) => [text, 120];
const story = [TASK, I_CALLED, I_DREW];
const endsWith = (...ending) => [...story, ...ending.map(text => [text, 140])];
const opensWith = (...rest) => [RESULT, ...rest];

/** The answer that made Nia give the advice. */
const FIRST_ANSWERS = {
  no_result: story,
  result_buried: [TASK, I_CALLED, I_DREW, I_CALLED, I_DREW, I_CALLED, I_DREW, I_CALLED, I_DREW, ['In the end we won the account.', 140]],
  we_hides_you: [TASK, WE_CALLED, WE_DREW, RESULT],
  result_rushed: [...story, [RESULT[0], 230]],
};

const FOLLOWED = {
  no_result: {
    nr1: { retry: [I_DREW, ['Afterwards, customers stopped sending us worried emails.', 140]], ai: { 2: 'result' } },
    nr2: { retry: endsWith('As a result, nobody missed a payment that month.') },
    nr3: { retry: endsWith('It did work, and every customer was moved over by June.'), ai: { 4: 'result' } },
    nr4: { retry: endsWith('Maria in sales finally stopped getting angry calls.'), ai: { 4: 'result' } },
    nr5: { retry: endsWith('A switch used to take ten days, and now it takes two.'), ai: { 4: 'result' } },
    nrd1: { retry: [['In the end, every customer moved over without a single late bill.', 140], ...story] },
    nrd2: { retry: endsWith('We cut late payments by 30 percent.') },
    nrd3: { retry: endsWith('So the sales team could finally answer questions on their own.'), ai: { 4: 'result' } },
    nrd4: { retry: endsWith('It turned out really well, and customers still thank us for it.'), ai: { 4: 'result' } },
    nrd5: { retry: endsWith('In the end, every customer moved over without a single late bill.') },
  },
  result_buried: {
    rb1: { retry: opensWith(TASK, I_CALLED, I_DREW, I_CALLED, I_DREW) },
    rb2: { retry: [TASK, RESULT, I_CALLED, I_DREW, I_CALLED, I_DREW] },
    rb3: { retry: [...story, I_CALLED, I_DREW, ['In the end we won the account.', 140], ['The head of sales noticed first, and she told the whole company about it.', 140]], ai: { 7: 'result' } },
    rb4: { retry: [TASK, I_CALLED, I_DREW, RESULT, ['As a result, we won the account and two more like it.', 140]] },
    rb5: { retry: [...story, slowly(RESULT)] },
    rbd1: { retry: opensWith(TASK, I_CALLED, I_DREW) },
    rbd2: { retry: opensWith(I_CALLED, I_DREW) },
    rbd3: { retry: [TASK, I_CALLED, RESULT, I_DREW, I_CALLED] },
    rbd4: { retry: [I_CALLED, I_DREW, RESULT] },
    rbd5: { retry: opensWith(["Here's how that happened.", 140], TASK, I_CALLED, I_DREW), ai: { 2: 'setup' } },
  },
  we_hides_you: {
    we1: { retry: [I_CALLED] },
    we2: { retry: [TASK, WE_CALLED, I_DREW, RESULT] },
    we3: { retry: [TASK, ['I owned the customer calls, and the others did the testing.', 140], WE_DREW, RESULT] },
    we4: { retry: [TASK, ['I sat with the phone and wrote every worry on a yellow card.', 140], WE_DREW, RESULT] },
    we5: { retry: [TASK, WE_CALLED, WE_DREW, ['My part was drawing the three steps on one page.', 140], RESULT] },
    wed1: { retry: [['I called the customers.', 140], ['I drew the three steps.', 140], ['I trained the night shift.', 140]] },
    wed2: { retry: [['I spent the morning on the phone with customers.', 140], ['Then I drew the three steps.', 140], RESULT], ai: { 1: 'action' } },
    wed3: { retry: [TASK, WE_CALLED, ['I made the first ten calls myself.', 140], WE_DREW, ['I picked the three steps.', 140], RESULT] },
    wed4: { retry: [['I decided to call people first, and I turned down sending an email.', 140]] },
    wed5: { retry: [TASK, I_CALLED, WE_DREW, RESULT] },
  },
  result_rushed: {
    rr1: { retry: [RESULT] },
    rr2: { retry: [...story, RESULT] },
    rr3: { retry: [...story, slowly(RESULT)] },
    rr4: { retry: [slowly(RESULT)] },
    rr5: { retry: [slowly(RESULT)] },
    rrd1: { retry: [RESULT] },
    rrd2: { retry: [RESULT] },
    rrd3: { retry: [I_DREW, RESULT] },
    rrd4: { retry: [slowly(RESULT)] },
    rrd5: { retry: [slowly(RESULT)] },
  },
};

module.exports = { FIRST_ANSWERS, FOLLOWED };
