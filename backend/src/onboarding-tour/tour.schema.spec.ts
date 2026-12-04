import { DEFAULT_STEPS, validateSteps } from './tour.schema';

describe('welcome tour steps', () => {
  it('accepts the default tour as it is', () => {
    const { steps, errors } = validateSteps(DEFAULT_STEPS);
    expect(errors).toEqual([]);
    expect(steps).toEqual(DEFAULT_STEPS);
  });

  it('reports bad steps instead of saving them', () => {
    const { errors } = validateSteps([
      { id: 'a', target: 'home.networth', title: 'One', body: 'Line', rules: [] },
      { id: 'a', target: 'nowhere', title: '', body: '', rules: ['smsOn', 'noSms'] },
    ]);
    expect(errors.join(' ')).toMatch(/used twice/);
    expect(errors.join(' ')).toMatch(/where it points/);
    expect(errors.join(' ')).toMatch(/add a title/);
    expect(errors.join(' ')).toMatch(/can't both apply/);
  });

  it('drops unknown rules and trims text', () => {
    const { steps, errors } = validateSteps([
      { id: 'Quick', target: 'home.quick', title: '  Shortcuts  ', body: 'Tap\n  one', rules: ['smsOn', 'bogus'], enabled: false },
    ]);
    expect(errors).toEqual([]);
    expect(steps[0]).toEqual({ id: 'quick', target: 'home.quick', title: 'Shortcuts', body: 'Tap one', rules: ['smsOn'], enabled: false });
  });

  it('rejects something that is not a list', () => {
    expect(validateSteps({}).errors).toEqual(['Steps must be a list.']);
  });
});
