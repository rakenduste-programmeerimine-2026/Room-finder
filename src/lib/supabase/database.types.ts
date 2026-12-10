export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      curriculum_institutes: {
        Row: {
          code: string
          created_at: string
          institute: string
          university: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          institute: string
          university: string
          updated_at?: string
        }
        Update: {
          code?: string
          created_at?: string
          institute?: string
          university?: string
          updated_at?: string
        }
        Relationships: []
      }
      room_class_rules: {
        Row: {
          asio_class: string
          complexity:
            | Database["public"]["Enums"]["room_acquisition_complexity"]
            | null
          created_at: string
          restricted: boolean
          synced: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          asio_class: string
          complexity?:
            | Database["public"]["Enums"]["room_acquisition_complexity"]
            | null
          created_at?: string
          restricted?: boolean
          synced?: boolean
          updated_at?: string
        }
        Update: {
          asio_class?: string
          complexity?:
            | Database["public"]["Enums"]["room_acquisition_complexity"]
            | null
          created_at?: string
          restricted?: boolean
          synced?: boolean
          updated_at?: string
        }
        Relationships: []
      }
      room_sync_state: {
        Row: {
          approved_event_types: string[]
          created_at: string
          default_event_types: string[]
          id: boolean
          last_attempt_at: string | null
          last_synced_at: string | null
          rejected_event_types: string[]
          semester_safe_until: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          approved_event_types?: string[]
          created_at?: string
          default_event_types?: string[]
          id?: boolean
          last_attempt_at?: string | null
          last_synced_at?: string | null
          rejected_event_types?: string[]
          semester_safe_until?: string | null
          updated_at?: string
        }
        Update: {
          approved_event_types?: string[]
          created_at?: string
          default_event_types?: string[]
          id?: boolean
          last_attempt_at?: string | null
          last_synced_at?: string | null
          rejected_event_types?: string[]
          semester_safe_until?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      rooms: {
        Row: {
          active: boolean
          aliases: string[]
          asio_class: string | null
          asio_id: string | null
          asio_restricted: boolean | null
          bookable_for_teaching: boolean
          capacity: number | null
          capacity_override: number | null
          code: string
          complexity: Database["public"]["Enums"]["room_acquisition_complexity"]
          complexity_override:
            | Database["public"]["Enums"]["room_acquisition_complexity"]
            | null
          created_at: string
          event_types: string[]
          restricted: boolean
          restricted_override: boolean | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          aliases?: string[]
          asio_class?: string | null
          asio_id?: string | null
          asio_restricted?: boolean | null
          bookable_for_teaching?: boolean
          capacity?: number | null
          capacity_override?: number | null
          code: string
          complexity?: Database["public"]["Enums"]["room_acquisition_complexity"]
          complexity_override?:
            | Database["public"]["Enums"]["room_acquisition_complexity"]
            | null
          created_at?: string
          event_types?: string[]
          restricted?: boolean
          restricted_override?: boolean | null
          updated_at?: string
        }
        Update: {
          active?: boolean
          aliases?: string[]
          asio_class?: string | null
          asio_id?: string | null
          asio_restricted?: boolean | null
          bookable_for_teaching?: boolean
          capacity?: number | null
          capacity_override?: number | null
          code?: string
          complexity?: Database["public"]["Enums"]["room_acquisition_complexity"]
          complexity_override?:
            | Database["public"]["Enums"]["room_acquisition_complexity"]
            | null
          created_at?: string
          event_types?: string[]
          restricted?: boolean
          restricted_override?: boolean | null
          updated_at?: string
        }
        Relationships: []
      }
      saved_groups: {
        Row: {
          created_at: string
          id: string
          items: NonNullable<Json>
          kind: Database["public"]["Enums"]["saved_group_kind"]
          name: string
          owner_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          items: NonNullable<Json>
          kind: Database["public"]["Enums"]["saved_group_kind"]
          name: string
          owner_id?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          items?: NonNullable<Json>
          kind?: Database["public"]["Enums"]["saved_group_kind"]
          name?: string
          owner_id?: string
          updated_at?: string
        }
        Relationships: []
      }
      searches: {
        Row: {
          attendees: number | null
          complexity_weights: NonNullable<Json>
          created_at: string
          csv_filename: string | null
          curricula: Json | null
          duration_minutes: number
          error: string | null
          event_type: string
          id: string
          name: string | null
          owner_id: string
          result: Json | null
          room_items: NonNullable<Json>
          source_curriculum_group_id: string | null
          source_room_group_id: string | null
          started_at: string | null
          status: Database["public"]["Enums"]["search_status"]
          time_windows: NonNullable<Json>
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          attendees?: number | null
          complexity_weights?: NonNullable<Json>
          created_at?: string
          csv_filename?: string | null
          curricula?: Json | null
          duration_minutes: number
          error?: string | null
          event_type: string
          id?: string
          name?: string | null
          owner_id?: string
          result?: Json | null
          room_items: NonNullable<Json>
          source_curriculum_group_id?: string | null
          source_room_group_id?: string | null
          started_at?: string | null
          status?: Database["public"]["Enums"]["search_status"]
          time_windows: NonNullable<Json>
          updated_at?: string
        }
        Update: {
          attendees?: number | null
          complexity_weights?: NonNullable<Json>
          created_at?: string
          csv_filename?: string | null
          curricula?: Json | null
          duration_minutes?: number
          error?: string | null
          event_type?: string
          id?: string
          name?: string | null
          owner_id?: string
          result?: Json | null
          room_items?: NonNullable<Json>
          source_curriculum_group_id?: string | null
          source_room_group_id?: string | null
          started_at?: string | null
          status?: Database["public"]["Enums"]["search_status"]
          time_windows?: NonNullable<Json>
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "searches_source_curriculum_group_fk"
            columns: ["source_curriculum_group_id", "owner_id"]
            isOneToOne: false
            referencedRelation: "saved_groups"
            referencedColumns: ["id", "owner_id"]
          },
          {
            foreignKeyName: "searches_source_room_group_fk"
            columns: ["source_room_group_id", "owner_id"]
            isOneToOne: false
            referencedRelation: "saved_groups"
            referencedColumns: ["id", "owner_id"]
          },
        ]
      }
    }
    Views: {
      rooms_effective: {
        Row: {
          active: boolean | null
          aliases: string[] | null
          asio_capacity: number | null
          asio_class: string | null
          asio_id: string | null
          bookable_for_teaching: boolean | null
          capacity: number | null
          capacity_override: number | null
          code: string | null
          complexity:
            | Database["public"]["Enums"]["room_acquisition_complexity"]
            | null
          complexity_override:
            | Database["public"]["Enums"]["room_acquisition_complexity"]
            | null
          created_at: string | null
          event_types: string[] | null
          hand_complexity:
            | Database["public"]["Enums"]["room_acquisition_complexity"]
            | null
          listed: boolean | null
          own_restricted: boolean | null
          restricted: boolean | null
          restricted_override: boolean | null
          updated_at: string | null
        }
        ComputedFields: never
        Relationships: []
      }
    }
    Functions: {
      apply_room_sync: {
        Args: { p_plan: Json; p_synced_at: string }
        Returns: undefined
      }
      claim_room_sync_attempt: {
        Args: { p_min_gap_ms: number; p_now: string }
        Returns: boolean
      }
      decide_event_type: {
        Args: { p_decision: string; p_event_type: string }
        Returns: boolean
      }
      event_type_decisions: {
        Args: Record<PropertyKey, never>
        Returns: {
          decision: string
          event_type: string
        }[]
      }
      event_type_popularity: {
        Args: Record<PropertyKey, never>
        Returns: {
          event_type: string
          use_count: number
        }[]
      }
      event_type_review_queue: {
        Args: Record<PropertyKey, never>
        Returns: {
          event_type: string
          user_count: number
        }[]
      }
      get_room_sync_state: {
        Args: Record<PropertyKey, never>
        Returns: Record<string, unknown>
      }
      get_semester_safe_until: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      is_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_utc_instant: { Args: { value: Json }; Returns: boolean }
      is_valid_complexity_weights: { Args: { weights: Json }; Returns: boolean }
      is_valid_group_items: {
        Args: {
          items: Json
          kind: Database["public"]["Enums"]["saved_group_kind"]
        }
        Returns: boolean
      }
      is_valid_json_text: {
        Args: { key: string; max_length: number; obj: Json; required: boolean }
        Returns: boolean
      }
      is_valid_label_array: {
        Args: { labels: string[]; max_count: number; max_length: number }
        Returns: boolean
      }
      is_valid_time_children: {
        Args: { key: string; min_count: number; node: Json }
        Returns: boolean
      }
      is_valid_time_node: {
        Args: {
          allowed_keys: string[]
          node: Json
          parent_end: string
          parent_start: string
        }
        Returns: boolean
      }
      is_valid_time_windows: { Args: { windows: Json }; Returns: boolean }
      set_room_capacity: {
        Args: { p_capacity: number; p_code: string }
        Returns: boolean
      }
      set_room_overrides: {
        Args: {
          p_code: string
          p_complexity: Database["public"]["Enums"]["room_acquisition_complexity"]
          p_restricted: boolean
        }
        Returns: boolean
      }
      set_semester_safe_until: {
        Args: { p_safe_until: string }
        Returns: undefined
      }
      undo_event_type_decision: {
        Args: { p_event_type: string }
        Returns: boolean
      }
    }
    Enums: {
      room_acquisition_complexity:
        | "google_form"
        | "institute_permission"
        | "university_permission"
        | "contact_owner"
        | "other"
      saved_group_kind: "room" | "curriculum"
      search_status: "pending" | "running" | "done" | "failed"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      room_acquisition_complexity: [
        "google_form",
        "institute_permission",
        "university_permission",
        "contact_owner",
        "other",
      ],
      saved_group_kind: ["room", "curriculum"],
      search_status: ["pending", "running", "done", "failed"],
    },
  },
} as const
