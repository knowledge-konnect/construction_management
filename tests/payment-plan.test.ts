import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { buildPlan, findNextSteps } from '../server/src/projects/paymentPlan.ts';
import { canPay, planMatches } from '../server/src/receiptMatching.ts';

const quotation = {
    grand_total: 1000,
    payment_schedules: [
        { id: 's2', stage_name: 'Handover', percentage: 60, amount: 600, display_order: 2 },
        { id: 's1', stage_name: 'Advance', percentage: 40, amount: null, display_order: 1 },
    ],
};
const invoice = (over: object) => ({ id: 'i1', invoice_number: 'INV1', status: 'Issued', grand_total: 400, paid_amount: 0, outstanding_amount: 400, due_date: null, payment_schedule_id: null, ...over });

describe('payment plan', () => {
    test('stages come in order, and a missing amount is worked out from the percentage', () => {
        assert.deepEqual(buildPlan(quotation, []).map(({ id, amount, status }) => [id, amount, status]), [['s1', 400, 'not_asked'], ['s2', 600, 'not_asked']]);
        assert.deepEqual(buildPlan(null, []), []);
    });

    test('the status follows the invoice of the stage', () => {
        const status = (over: object) => buildPlan(quotation, [invoice({ payment_schedule_id: 's1', ...over })])[0].status;
        assert.equal(status({}), 'asked');
        assert.equal(status({ status: 'Draft' }), 'draft');
        assert.equal(status({ paid_amount: 100, outstanding_amount: 300 }), 'part_paid');
        assert.equal(status({ paid_amount: 400, outstanding_amount: 0 }), 'paid');
        assert.equal(status({ status: 'Cancelled' }), 'not_asked');
    });

    test('an invoice made without the plan covers the first stage, so it is not asked for twice', () => {
        assert.deepEqual(buildPlan(quotation, [invoice({})]).map((stage) => stage.status), ['asked_elsewhere', 'not_asked']);
        assert.deepEqual(buildPlan(quotation, [invoice({ grand_total: 399 })]).map((stage) => stage.status), ['not_asked', 'not_asked']);
        assert.deepEqual(buildPlan(quotation, [invoice({ status: 'Cancelled' })]).map((stage) => stage.status), ['not_asked', 'not_asked']);
    });
});

describe('extra work in the payment plan', () => {
    const extra = (over: object = {}) => ({ id: 'x1', title: 'Gate', amount: 250.5, status: 'approved', ...over });
    test('only approved extra work joins the plan, after the quotation stages', () => {
        const plan = buildPlan(quotation, [], [extra(), extra({ id: 'x2', status: 'sent' }), extra({ id: 'x3', status: 'rejected' })]);
        assert.deepEqual(plan.map(({ id, name, amount, status, extra: isExtra }) => [id, name, amount, status, isExtra ?? false]), [['s1', 'Advance', 400, 'not_asked', false], ['s2', 'Handover', 600, 'not_asked', false], ['x1', 'Extra work: Gate', 250.5, 'not_asked', true]]);
    });
    test('its invoice sets its status, and does not count for the quotation stages', () => {
        const plan = buildPlan(quotation, [invoice({ grand_total: 400, extra_work_id: 'x1', paid_amount: 400, outstanding_amount: 0 })], [extra()]);
        assert.deepEqual(plan.map((stage) => stage.status), ['not_asked', 'not_asked', 'paid']);
    });
    test('it can be asked for at once, without waiting for the work stages', () => {
        const paid = [invoice({ payment_schedule_id: 's1', paid_amount: 400, outstanding_amount: 0 })];
        const steps = (extras: object[]) => findNextSteps({ status: 'in_progress' }, [{ id: 'w1', name: 'Roof', status: 'pending' }], buildPlan(quotation, paid, extras), paid, '2027-01-10');
        assert.deepEqual(steps([]).map((step) => step.kind), ['start_work']);
        assert.deepEqual(steps([extra()])[0], { kind: 'ask_payment', paymentStageId: 'x1', stageName: 'Extra work: Gate', amount: 250.5 });
    });
});

describe('next step of a project', () => {
    const today = '2027-01-10';
    const work = [{ id: 'w1', name: 'Foundation', status: 'pending' }, { id: 'w2', name: 'Roof', status: 'pending' }];
    const next = (project: object, stages: object[], invoices: object[] = []) => findNextSteps({ status: 'in_progress', ...project }, stages, buildPlan(quotation, invoices), invoices, today);

    test('a new project: ask for the advance and start the first work', () => {
        assert.deepEqual(next({ status: 'planned' }, work).map((step) => step.kind), ['ask_payment', 'start_work']);
    });

    test('starting work also offers the stages after the first waiting one', () => {
        const step = next({}, [{ id: 'w0', name: 'Design', status: 'completed' }, ...work]).find((one) => one.kind === 'start_work');
        assert.deepEqual(step, { kind: 'start_work', stageId: 'w1', stageName: 'Foundation', laterStages: [{ id: 'w2', name: 'Roof' }] });
    });

    test('money that was asked for is collected before the next payment is asked for', () => {
        const [step] = next({}, work, [invoice({ payment_schedule_id: 's1', paid_amount: 100, outstanding_amount: 300, due_date: '2027-01-09' })]);
        assert.deepEqual(step, { kind: 'collect', stageName: 'Advance', amount: 300, dueDate: '2027-01-09', overdue: true });
        const [dueToday] = next({}, work, [invoice({ payment_schedule_id: 's1', due_date: today })]);
        assert.equal(dueToday.kind === 'collect' && dueToday.overdue, false);
    });

    test('the next payment is suggested when the work done reaches the part already asked for', () => {
        const advancePaid = [invoice({ payment_schedule_id: 's1', paid_amount: 400, outstanding_amount: 0 })];
        assert.deepEqual(next({}, work, advancePaid).map((step) => step.kind), ['start_work']);
        const [step] = next({}, [{ id: 'w1', name: 'Foundation', status: 'completed' }, work[1]], advancePaid);
        assert.equal(step.kind === 'ask_payment' && step.paymentStageId, 's2');
    });

    test('running work is finished first, and work on hold is not started', () => {
        assert.deepEqual(next({}, [{ id: 'w1', name: 'Foundation', status: 'in_progress' }, work[1]])[1], { kind: 'finish_work', stageId: 'w1', stageName: 'Foundation' });
        assert.equal(next({ status: 'on_hold' }, work).some((step) => step.kind === 'start_work'), false);
    });

    test('a project is closed only when all work is done and all money is in', () => {
        const done = [{ id: 'w1', name: 'Foundation', status: 'completed' }, { id: 'w2', name: 'Roof', status: 'skipped' }];
        assert.deepEqual(next({}, done).map((step) => step.kind), ['ask_payment']);
        const paid = [invoice({ payment_schedule_id: 's1', paid_amount: 400, outstanding_amount: 0 }), invoice({ id: 'i2', payment_schedule_id: 's2', grand_total: 600, paid_amount: 600, outstanding_amount: 0 })];
        assert.deepEqual(next({}, done, paid), [{ kind: 'close_project' }]);
        assert.deepEqual(next({ status: 'completed' }, done, paid), []);
    });
});

describe('matching payments to invoices', () => {
    test('pays the oldest first and never more than is owed or received', () => {
        const unpaid = [{ id: 'a', unpaid: 300 }, { id: 'b', unpaid: 0 }, { id: 'c', unpaid: 200.5 }];
        assert.deepEqual(planMatches(400, unpaid), [{ id: 'a', amount: 300 }, { id: 'c', amount: 100 }]);
        assert.deepEqual(planMatches(1000, unpaid), [{ id: 'a', amount: 300 }, { id: 'c', amount: 200.5 }]);
        assert.deepEqual(planMatches(0, unpaid), []);
    });

    test('money of one project never pays another project', () => {
        assert.equal(canPay('p1', 'p1'), true);
        assert.equal(canPay('p1', 'p2'), false);
        assert.equal(canPay('p1', null), false);
        assert.equal(canPay(null, 'p2'), true);
    });
});
