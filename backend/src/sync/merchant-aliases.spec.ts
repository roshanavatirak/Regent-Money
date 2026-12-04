import { cleanAliases, MAX_ALIASES_PER_REQUEST, MAX_ALIAS_NAME } from './merchant-aliases';

describe('merchant aliases from the phone', () => {
  it('keys by the app merchant key and keeps Hindi', () => {
    expect(cleanAliases({ aliases: [{ spoken: 'स्विग्गी', name: 'Swiggy Food' }, { spoken: 'Movie Tickets, Rahul!', name: ' Rahul ' }] })).toEqual([
      { spokenKey: 'स्विग्गी', name: 'Swiggy Food' },
      { spokenKey: 'movie tickets rahul', name: 'Rahul' },
    ]);
  });

  it('allows a blank name, drops junk and same-as-said, keeps the last of a key', () => {
    const out = cleanAliases({
      aliases: [
        { spoken: 'xyz', name: '' },
        { spoken: '', name: 'Nothing' },
        { spoken: 'swiggy', name: 'Swiggy' },
        { spoken: 42, name: 'x' },
        { spoken: 'abc', name: 'First' },
        { spoken: 'ABC', name: 'Second' },
      ],
    });
    expect(out).toEqual([
      { spokenKey: 'xyz', name: '' },
      { spokenKey: 'abc', name: 'Second' },
    ]);
  });

  it('caps names, markup and the batch size', () => {
    expect(cleanAliases({ aliases: [{ spoken: 'a b', name: '<b>' + 'x'.repeat(200) }] })[0].name).toHaveLength(MAX_ALIAS_NAME);
    expect(cleanAliases({ aliases: [{ spoken: 'a b', name: '<b>Rahul</b>' }] })[0].name).toBe('b Rahul /b');
    const many = Array.from({ length: 500 }, (_, i) => ({ spoken: `shop ${i}`, name: `Shop ${i} Ltd` }));
    expect(cleanAliases({ aliases: many })).toHaveLength(MAX_ALIASES_PER_REQUEST);
    expect(cleanAliases(null)).toEqual([]);
    expect(cleanAliases({ aliases: 'nope' })).toEqual([]);
  });
});
