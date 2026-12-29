import { skipToken, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { TicketPriority, TicketStatus } from '@team-x/shared-types';

import { ipc } from '@/lib/ipc.js';

export function useTickets(companyId: string | null) {
  return useQuery({
    queryKey: ['tickets', companyId],
    queryFn:
      companyId !== null && companyId.length > 0 ? () => ipc.tickets.list(companyId) : skipToken,
  });
}

export function useTicketDetail(ticketId: string | null) {
  return useQuery({
    queryKey: ['ticket-detail', ticketId],
    queryFn: ticketId !== null && ticketId.length > 0 ? () => ipc.tickets.get(ticketId) : skipToken,
    refetchInterval: 3000,
  });
}

export function useCreateTicket() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (req: Parameters<typeof ipc.tickets.create>[0]) => ipc.tickets.create(req),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['tickets'] });
      qc.invalidateQueries({ queryKey: ['schedule'] });
    },
  });
}

export function useAssignTicket() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (req: { ticketId: string; assigneeId: string }) => ipc.tickets.assign(req),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['tickets'] });
      qc.invalidateQueries({ queryKey: ['ticket-detail'] });
      qc.invalidateQueries({ queryKey: ['schedule'] });
    },
  });
}

export function useAddTicketParticipant() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (req: { ticketId: string; employeeId: string }) => ipc.tickets.addParticipant(req),
    onSuccess: (_data, variables) => {
      qc.invalidateQueries({ queryKey: ['tickets'] });
      qc.invalidateQueries({ queryKey: ['ticket-detail', variables.ticketId] });
    },
  });
}

export function useRemoveTicketParticipant() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (req: { ticketId: string; employeeId: string }) =>
      ipc.tickets.removeParticipant(req),
    onSuccess: (_data, variables) => {
      qc.invalidateQueries({ queryKey: ['tickets'] });
      qc.invalidateQueries({ queryKey: ['ticket-detail', variables.ticketId] });
    },
  });
}

export function useUpdateTicket() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (req: { ticketId: string; status?: TicketStatus; priority?: TicketPriority }) =>
      ipc.tickets.update(req),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['tickets'] });
      qc.invalidateQueries({ queryKey: ['ticket-detail'] });
      qc.invalidateQueries({ queryKey: ['schedule'] });
    },
  });
}

export function useAddTicketComment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (req: { ticketId: string; content: string }) => ipc.tickets.addComment(req),
    onSuccess: (_data, variables) => {
      qc.invalidateQueries({ queryKey: ['ticket-detail', variables.ticketId] });
    },
  });
}
