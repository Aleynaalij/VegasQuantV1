export type Access = {
  complimentary_premium?: boolean;
  trial_active?: boolean;
  trial_expires_at?: string | null;
  allowed: boolean;
  admin: boolean;
  admin_account?: boolean;
  member_code: string | null;
  expires_at: string | null;
};
export const noAccess: Access = {
  allowed: false,
  admin: false,
  member_code: null,
  expires_at: null,
};
export type Overview = {
  challenges: {
    id: string;
    number: number;
    status: string;
    current_stage: number;
    balance_cents: number;
    wins: number;
    losses: number;
  }[];
  stages: {
    stage_number: number;
    challenge_id: string;
    game_id: string | null;
    status: string;
  }[];
};
export type Plan = "full" | "monthly";
