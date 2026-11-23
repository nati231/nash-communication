#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/8accdfe9233a3fe67d414d5546ddec60061559f8b08f450425134d0fdf6e9268/contract';
import startContract from '../../snapshots/8accdfe9233a3fe67d414d5546ddec60061559f8b08f450425134d0fdf6e9268/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/9ebd4ce624d959aa30b61e8e522ce5d206bb8ee0492dc66b93135e4be3e62a73/contract';
import endContract from '../../snapshots/9ebd4ce624d959aa30b61e8e522ce5d206bb8ee0492dc66b93135e4be3e62a73/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, fn, primaryKey } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createTable({
        schema: 'public',
        table: 'MeetingParticipant',
        columns: [
          col('createdAt', 'timestamptz', {
            notNull: true,
            default: fn('now()'),
            codecRef: { codecId: 'pg/timestamptz-string@1' },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('meetingId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('userId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.addUnique({
        schema: 'public',
        table: 'MeetingParticipant',
        constraint: 'MeetingParticipant_meetingId_userId_key',
        columns: ['meetingId', 'userId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'MeetingParticipant',
        index: 'MeetingParticipant_meetingId_idx_ebb79f08',
        columns: ['meetingId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'MeetingParticipant',
        index: 'MeetingParticipant_userId_idx_a489d58a',
        columns: ['userId'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'MeetingParticipant',
        foreignKey: {
          name: 'MeetingParticipant_meetingId_fkey',
          columns: ['meetingId'],
          references: { schema: 'public', table: 'Meeting', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'MeetingParticipant',
        foreignKey: {
          name: 'MeetingParticipant_userId_fkey',
          columns: ['userId'],
          references: { schema: 'public', table: 'User', columns: ['id'] },
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
