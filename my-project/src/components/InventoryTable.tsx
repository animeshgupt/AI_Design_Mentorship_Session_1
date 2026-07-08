'use client';

import { useEffect, useState } from 'react';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import type { PracticeLogEntry } from '@/lib/notion';

export default function InventoryTable() {
  const [log, setLog] = useState<PracticeLogEntry[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    fetch('/api/inventory')
      .then(res => res.json())
      .then(data => {
        if (data.error) throw new Error(data.error);
        setLog(data.log);
      })
      .catch(e => setError(e.message));
  }, []);

  if (error) {
    return <p className="text-sm text-destructive">{error}</p>;
  }

  if (!log) {
    return <p className="text-sm text-muted-foreground">Loading inventory…</p>;
  }

  if (!log.length) {
    return (
      <p className="text-sm text-muted-foreground">
        No practice items yet. Add some via the chat.
      </p>
    );
  }

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Topic</TableHead>
          <TableHead>Times Practiced</TableHead>
          <TableHead>Total Minutes</TableHead>
          <TableHead>Last Practiced</TableHead>
          <TableHead>Self Rating</TableHead>
          <TableHead>Notes</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {log.map(item => (
          <TableRow key={item.id}>
            <TableCell className="font-medium">{item.topic}</TableCell>
            <TableCell>{item.timesPracticed}</TableCell>
            <TableCell>{item.totalMinutes}</TableCell>
            <TableCell>{item.lastPracticed || '—'}</TableCell>
            <TableCell>{item.selfRating || '—'}</TableCell>
            <TableCell className="whitespace-normal text-muted-foreground">
              {item.notes || '—'}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
