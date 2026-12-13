import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { SavePfEntryDto } from './pf.dto';

describe('PF entry checks', () => {
  it('a mistyped huge amount gets a plain message, not the raw limit', async () => {
    const dto = plainToInstance(SavePfEntryDto, { kind: 'contribution', dueMonth: '2026-12', salary: 1500015000 });
    const errors = await validate(dto);
    const messages = errors.flatMap((e) => Object.values(e.constraints ?? {}));
    expect(messages).toContain('That amount looks too big.');
    expect(messages.join(' ')).not.toMatch(/1000000000/);
  });
});
