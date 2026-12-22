// Сгенерировано командой `pnpm db:types`. Не редактируйте вручную.

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  public: {
    Tables: {
      credentials: {
        Row: {
          enabled: boolean;
          id: string;
          last_checked_at: string | null;
          name: string;
          provider: string;
          workspace_id: string;
        };
        ComputedFields: never;
        Insert: {
          enabled?: boolean;
          id?: string;
          last_checked_at?: string | null;
          name: string;
          provider: string;
          workspace_id: string;
        };
        Update: {
          enabled?: boolean;
          id?: string;
          last_checked_at?: string | null;
          name?: string;
          provider?: string;
          workspace_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "credentials_workspace_id_fkey";
            columns: ["workspace_id"];
            isOneToOne: false;
            referencedRelation: "workspaces";
            referencedColumns: ["id"];
          },
        ];
      };
      executions: {
        Row: {
          created_at: string;
          created_by: string | null;
          current_node_id: string | null;
          error_code: string | null;
          finished_at: string | null;
          id: string;
          mode: Database["public"]["Enums"]["execution_mode"];
          outcome: string | null;
          retry_of: string | null;
          row_revision: number;
          source: Database["public"]["Enums"]["execution_source"];
          started_at: string | null;
          status: Database["public"]["Enums"]["execution_status"];
          version_id: string | null;
          workflow_id: string;
          workspace_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          current_node_id?: string | null;
          error_code?: string | null;
          finished_at?: string | null;
          id?: string;
          mode?: Database["public"]["Enums"]["execution_mode"];
          outcome?: string | null;
          retry_of?: string | null;
          row_revision?: number;
          source: Database["public"]["Enums"]["execution_source"];
          started_at?: string | null;
          status?: Database["public"]["Enums"]["execution_status"];
          version_id?: string | null;
          workflow_id: string;
          workspace_id: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          current_node_id?: string | null;
          error_code?: string | null;
          finished_at?: string | null;
          id?: string;
          mode?: Database["public"]["Enums"]["execution_mode"];
          outcome?: string | null;
          retry_of?: string | null;
          row_revision?: number;
          source?: Database["public"]["Enums"]["execution_source"];
          started_at?: string | null;
          status?: Database["public"]["Enums"]["execution_status"];
          version_id?: string | null;
          workflow_id?: string;
          workspace_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "executions_retry_of_fkey";
            columns: ["retry_of"];
            isOneToOne: false;
            referencedRelation: "executions";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "executions_version_id_workflow_id_fkey";
            columns: ["version_id", "workflow_id"];
            isOneToOne: false;
            referencedRelation: "workflow_versions";
            referencedColumns: ["id", "workflow_id"];
          },
          {
            foreignKeyName: "executions_workspace_id_workflow_id_fkey";
            columns: ["workspace_id", "workflow_id"];
            isOneToOne: false;
            referencedRelation: "workflows";
            referencedColumns: ["workspace_id", "id"];
          },
        ];
      };
      profiles: {
        Row: {
          created_at: string;
          display_name: string | null;
          onboarded_at: string | null;
          timezone: string | null;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          display_name?: string | null;
          onboarded_at?: string | null;
          timezone?: string | null;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          display_name?: string | null;
          onboarded_at?: string | null;
          timezone?: string | null;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      step_attempts: {
        Row: {
          attempt_no: number;
          error_code: string | null;
          execution_id: string;
          finished_at: string | null;
          id: string;
          node_id: string;
          node_type: string;
          port: string | null;
          row_revision: number;
          seq: number;
          started_at: string;
          status: Database["public"]["Enums"]["attempt_status"];
          unsafe: boolean;
          workspace_id: string;
        };
        ComputedFields: never;
        Insert: {
          attempt_no: number;
          error_code?: string | null;
          execution_id: string;
          finished_at?: string | null;
          id?: string;
          node_id: string;
          node_type: string;
          port?: string | null;
          row_revision?: number;
          seq: number;
          started_at?: string;
          status?: Database["public"]["Enums"]["attempt_status"];
          unsafe?: boolean;
          workspace_id: string;
        };
        Update: {
          attempt_no?: number;
          error_code?: string | null;
          execution_id?: string;
          finished_at?: string | null;
          id?: string;
          node_id?: string;
          node_type?: string;
          port?: string | null;
          row_revision?: number;
          seq?: number;
          started_at?: string;
          status?: Database["public"]["Enums"]["attempt_status"];
          unsafe?: boolean;
          workspace_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "step_attempts_workspace_id_execution_id_fkey";
            columns: ["workspace_id", "execution_id"];
            isOneToOne: false;
            referencedRelation: "executions";
            referencedColumns: ["workspace_id", "id"];
          },
        ];
      };
      workflow_versions: {
        Row: {
          created_at: string;
          created_by: string | null;
          draft_revision: number;
          graph: NonNullable<Json>;
          id: string;
          number: number;
          trigger_type: Database["public"]["Enums"]["trigger_type"];
          workflow_id: string;
          workspace_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          draft_revision: number;
          graph: NonNullable<Json>;
          id?: string;
          number: number;
          trigger_type: Database["public"]["Enums"]["trigger_type"];
          workflow_id: string;
          workspace_id: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          draft_revision?: number;
          graph?: NonNullable<Json>;
          id?: string;
          number?: number;
          trigger_type?: Database["public"]["Enums"]["trigger_type"];
          workflow_id?: string;
          workspace_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "workflow_versions_workspace_id_workflow_id_fkey";
            columns: ["workspace_id", "workflow_id"];
            isOneToOne: false;
            referencedRelation: "workflows";
            referencedColumns: ["workspace_id", "id"];
          },
        ];
      };
      workflows: {
        Row: {
          archived_at: string | null;
          created_at: string;
          created_by: string | null;
          draft_graph: NonNullable<Json>;
          id: string;
          is_active: boolean;
          name: string;
          published_version_id: string | null;
          revision: number;
          trigger_type: Database["public"]["Enums"]["trigger_type"] | null;
          updated_at: string;
          updated_by: string | null;
          workspace_id: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          created_at?: string;
          created_by?: string | null;
          draft_graph: NonNullable<Json>;
          id?: string;
          is_active?: boolean;
          name: string;
          published_version_id?: string | null;
          revision?: number;
          trigger_type?: Database["public"]["Enums"]["trigger_type"] | null;
          updated_at?: string;
          updated_by?: string | null;
          workspace_id: string;
        };
        Update: {
          archived_at?: string | null;
          created_at?: string;
          created_by?: string | null;
          draft_graph?: NonNullable<Json>;
          id?: string;
          is_active?: boolean;
          name?: string;
          published_version_id?: string | null;
          revision?: number;
          trigger_type?: Database["public"]["Enums"]["trigger_type"] | null;
          updated_at?: string;
          updated_by?: string | null;
          workspace_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "workflows_published_version_fk";
            columns: ["published_version_id", "id"];
            isOneToOne: false;
            referencedRelation: "workflow_versions";
            referencedColumns: ["id", "workflow_id"];
          },
          {
            foreignKeyName: "workflows_workspace_id_fkey";
            columns: ["workspace_id"];
            isOneToOne: false;
            referencedRelation: "workspaces";
            referencedColumns: ["id"];
          },
        ];
      };
      workspace_members: {
        Row: {
          created_at: string;
          role: Database["public"]["Enums"]["workspace_role"];
          user_id: string;
          workspace_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          role: Database["public"]["Enums"]["workspace_role"];
          user_id: string;
          workspace_id: string;
        };
        Update: {
          created_at?: string;
          role?: Database["public"]["Enums"]["workspace_role"];
          user_id?: string;
          workspace_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "workspace_members_workspace_id_fkey";
            columns: ["workspace_id"];
            isOneToOne: false;
            referencedRelation: "workspaces";
            referencedColumns: ["id"];
          },
        ];
      };
      workspaces: {
        Row: {
          created_at: string;
          id: string;
          name: string;
          retention_days: number;
          store_payloads: boolean;
          timezone: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          name: string;
          retention_days?: number;
          store_payloads?: boolean;
          timezone?: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          name?: string;
          retention_days?: number;
          store_payloads?: boolean;
          timezone?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      admin_bootstrap_owner: { Args: { p_user_id: string; p_workspace_name?: string }; Returns: Json };
      admin_configure_runner: { Args: { p_key: string; p_url: string }; Returns: undefined };
      admin_installation_owner: { Args: Record<PropertyKey, never>; Returns: string };
      api_cancel_execution: { Args: { p_actor_id: string; p_execution_id: string }; Returns: Json };
      api_create_workflow: {
        Args: { p_actor_id: string; p_graph: Json; p_name: string; p_workspace_id: string };
        Returns: Json;
      };
      api_credential: {
        Args: { p_action: string; p_actor_id: string; p_params: Json; p_workspace_id: string };
        Returns: Json;
      };
      api_publish_workflow: {
        Args: { p_actor_id: string; p_expected_revision: number; p_workflow_id: string };
        Returns: Json;
      };
      api_rotate_hook: { Args: { p_actor_id: string; p_workflow_id: string }; Returns: Json };
      api_save_draft: {
        Args: {
          p_actor_id: string;
          p_expected_revision: number;
          p_graph?: Json;
          p_name?: string;
          p_workflow_id: string;
        };
        Returns: Json;
      };
      api_schedule_preview: { Args: { p_config: Json }; Returns: Json };
      api_set_workflow_state: { Args: { p_action: string; p_actor_id: string; p_workflow_id: string }; Returns: Json };
      api_start_execution: {
        Args: { p_actor_id: string; p_idempotency_key: string; p_input: Json; p_workflow_id: string };
        Returns: Json;
      };
      api_submit_execution: {
        Args: { p_actor_id: string; p_idempotency_key: string; p_input: Json; p_request: Json; p_workflow_id: string };
        Returns: Json;
      };
      complete_setup: { Args: { p_display_name: string; p_timezone: string }; Returns: Json };
      dashboard_stats: { Args: { p_workspace_id: string }; Returns: Json };
      get_execution_details: { Args: { p_execution_id: string }; Returns: Json };
      get_session_context: { Args: Record<PropertyKey, never>; Returns: Json };
      hook_accept: {
        Args: { p_body: Json; p_key: string; p_public_id: string; p_secret_hash: string; p_source_hash: string };
        Returns: Json;
      };
      hook_admit: { Args: { p_public_id: string; p_source_hash: string }; Returns: Json };
      list_timezones: {
        Args: Record<PropertyKey, never>;
        Returns: {
          name: string;
          utc_offset: string;
        }[];
      };
      runner_claim_batch: { Args: { p_limit?: number; p_runner_key: string }; Returns: Json };
      runner_credential: { Args: { p_attempt: string; p_lease: string }; Returns: string };
      runner_finish_step: {
        Args: { p_attempt_id: string; p_lease_token: string; p_message_id: number; p_result: Json };
        Returns: Json;
      };
      update_settings: {
        Args: {
          p_display_name?: string;
          p_retention_days?: number;
          p_store_payloads?: boolean;
          p_timezone?: string;
          p_workspace_id?: string;
          p_workspace_name?: string;
          p_workspace_timezone?: string;
        };
        Returns: Json;
      };
    };
    Enums: {
      attempt_status: "running" | "succeeded" | "failed" | "interrupted" | "uncertain";
      execution_mode: "production" | "test";
      execution_source: "manual" | "webhook" | "schedule" | "retry" | "test";
      execution_status: "queued" | "running" | "waiting" | "succeeded" | "failed" | "cancelled" | "uncertain";
      trigger_type: "manual" | "webhook" | "schedule";
      workspace_role: "owner" | "admin" | "editor" | "viewer";
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    keyof (DefaultSchema["Tables"] & DefaultSchema["Views"]) | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema["CompositeTypes"] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {
      attempt_status: ["running", "succeeded", "failed", "interrupted", "uncertain"],
      execution_mode: ["production", "test"],
      execution_source: ["manual", "webhook", "schedule", "retry", "test"],
      execution_status: ["queued", "running", "waiting", "succeeded", "failed", "cancelled", "uncertain"],
      trigger_type: ["manual", "webhook", "schedule"],
      workspace_role: ["owner", "admin", "editor", "viewer"],
    },
  },
} as const;
