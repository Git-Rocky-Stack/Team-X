/**
 * The id every row uses for the person at this machine.
 *
 * It is a stored key, never shown: the interface says "You". Existing databases
 * hold it in messages, tickets, events and memberships, so the value cannot
 * change without a migration. Import it instead of writing it out.
 */
export const HUMAN_USER_ID = 'rocky';
