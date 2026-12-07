// @ts-nocheck -- ported prototype code; strict types pending
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18";
  };
  public: {
    Tables: {
      app_milestones: {
        Row: {
          done_at: string;
          key: string;
        };
        ComputedFields: never;
        Insert: {
          done_at?: string;
          key: string;
        };
        Update: {
          done_at?: string;
          key?: string;
        };
        Relationships: [];
      };
      audit_events: {
        Row: {
          access_source: string | null;
          action: string;
          actor_active_snapshot: boolean | null;
          actor_email_snapshot: string | null;
          actor_name_snapshot: string | null;
          actor_role_snapshot: string | null;
          actor_user_id: string | null;
          cf_colo: string | null;
          cf_ray: string | null;
          chain_position: number | null;
          client_hints: Json | null;
          created_at: string;
          device_id_hash: string | null;
          document_uuid: string | null;
          entity_id: string | null;
          entity_type: string;
          entry_hash: string | null;
          export_uuid: string | null;
          file_category: string | null;
          file_checksum: string | null;
          file_classification: string | null;
          file_confidential: boolean | null;
          file_mime: string | null;
          file_size: number | null;
          file_version: number | null;
          file_view_only: boolean | null;
          geo_city: string | null;
          geo_country: string | null;
          geo_region: string | null;
          geo_timezone: string | null;
          http_protocol: string | null;
          id: number;
          ip_address: string | null;
          metadata: NonNullable<Json>;
          network_asn: number | null;
          network_organization: string | null;
          organization_id: string;
          outcome: string | null;
          previous_hash: string | null;
          project_id: string | null;
          request_id: string | null;
          session_id_hash: string | null;
          signed_url_expires_at: string | null;
          tls_version: string | null;
          user_agent: string | null;
          watermarked: boolean | null;
        };
        ComputedFields: never;
        Insert: {
          access_source?: string | null;
          action: string;
          actor_active_snapshot?: boolean | null;
          actor_email_snapshot?: string | null;
          actor_name_snapshot?: string | null;
          actor_role_snapshot?: string | null;
          actor_user_id?: string | null;
          cf_colo?: string | null;
          cf_ray?: string | null;
          chain_position?: number | null;
          client_hints?: Json | null;
          created_at?: string;
          device_id_hash?: string | null;
          document_uuid?: string | null;
          entity_id?: string | null;
          entity_type: string;
          entry_hash?: string | null;
          export_uuid?: string | null;
          file_category?: string | null;
          file_checksum?: string | null;
          file_classification?: string | null;
          file_confidential?: boolean | null;
          file_mime?: string | null;
          file_size?: number | null;
          file_version?: number | null;
          file_view_only?: boolean | null;
          geo_city?: string | null;
          geo_country?: string | null;
          geo_region?: string | null;
          geo_timezone?: string | null;
          http_protocol?: string | null;
          id?: never;
          ip_address?: string | null;
          metadata?: NonNullable<Json>;
          network_asn?: number | null;
          network_organization?: string | null;
          organization_id: string;
          outcome?: string | null;
          previous_hash?: string | null;
          project_id?: string | null;
          request_id?: string | null;
          session_id_hash?: string | null;
          signed_url_expires_at?: string | null;
          tls_version?: string | null;
          user_agent?: string | null;
          watermarked?: boolean | null;
        };
        Update: {
          access_source?: string | null;
          action?: string;
          actor_active_snapshot?: boolean | null;
          actor_email_snapshot?: string | null;
          actor_name_snapshot?: string | null;
          actor_role_snapshot?: string | null;
          actor_user_id?: string | null;
          cf_colo?: string | null;
          cf_ray?: string | null;
          chain_position?: number | null;
          client_hints?: Json | null;
          created_at?: string;
          device_id_hash?: string | null;
          document_uuid?: string | null;
          entity_id?: string | null;
          entity_type?: string;
          entry_hash?: string | null;
          export_uuid?: string | null;
          file_category?: string | null;
          file_checksum?: string | null;
          file_classification?: string | null;
          file_confidential?: boolean | null;
          file_mime?: string | null;
          file_size?: number | null;
          file_version?: number | null;
          file_view_only?: boolean | null;
          geo_city?: string | null;
          geo_country?: string | null;
          geo_region?: string | null;
          geo_timezone?: string | null;
          http_protocol?: string | null;
          id?: never;
          ip_address?: string | null;
          metadata?: NonNullable<Json>;
          network_asn?: number | null;
          network_organization?: string | null;
          organization_id?: string;
          outcome?: string | null;
          previous_hash?: string | null;
          project_id?: string | null;
          request_id?: string | null;
          session_id_hash?: string | null;
          signed_url_expires_at?: string | null;
          tls_version?: string | null;
          user_agent?: string | null;
          watermarked?: boolean | null;
        };
        Relationships: [
          {
            foreignKeyName: "audit_events_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "audit_events_project_id_fkey";
            columns: ["project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
        ];
      };
      broadcast_acknowledgements: {
        Row: {
          acknowledged_at: string;
          broadcast_id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          acknowledged_at?: string;
          broadcast_id: string;
          user_id: string;
        };
        Update: {
          acknowledged_at?: string;
          broadcast_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "broadcast_acknowledgements_broadcast_id_fkey";
            columns: ["broadcast_id"];
            isOneToOne: false;
            referencedRelation: "broadcasts";
            referencedColumns: ["id"];
          },
        ];
      };
      broadcasts: {
        Row: {
          audience: string;
          author_user_id: string;
          body: string;
          created_at: string;
          expires_at: string | null;
          id: string;
          is_test: boolean;
          organization_id: string;
          project_id: string | null;
          urgent: boolean;
        };
        ComputedFields: never;
        Insert: {
          audience: string;
          author_user_id: string;
          body: string;
          created_at?: string;
          expires_at?: string | null;
          id?: string;
          is_test?: boolean;
          organization_id: string;
          project_id?: string | null;
          urgent?: boolean;
        };
        Update: {
          audience?: string;
          author_user_id?: string;
          body?: string;
          created_at?: string;
          expires_at?: string | null;
          id?: string;
          is_test?: boolean;
          organization_id?: string;
          project_id?: string | null;
          urgent?: boolean;
        };
        Relationships: [
          {
            foreignKeyName: "broadcasts_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "broadcasts_project_id_fkey";
            columns: ["project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
        ];
      };
      budget_lines: {
        Row: {
          actual_amount: number | null;
          approved_at: string | null;
          approved_by: string | null;
          category: string;
          created_at: string;
          deleted_at: string | null;
          id: string;
          line_type: string;
          planned_amount: number;
          prior_year_amount: number | null;
          project_id: string;
          updated_at: string;
          vendor: string | null;
          version: number;
        };
        ComputedFields: never;
        Insert: {
          actual_amount?: number | null;
          approved_at?: string | null;
          approved_by?: string | null;
          category: string;
          created_at?: string;
          deleted_at?: string | null;
          id?: string;
          line_type: string;
          planned_amount?: number;
          prior_year_amount?: number | null;
          project_id: string;
          updated_at?: string;
          vendor?: string | null;
          version?: number;
        };
        Update: {
          actual_amount?: number | null;
          approved_at?: string | null;
          approved_by?: string | null;
          category?: string;
          created_at?: string;
          deleted_at?: string | null;
          id?: string;
          line_type?: string;
          planned_amount?: number;
          prior_year_amount?: number | null;
          project_id?: string;
          updated_at?: string;
          vendor?: string | null;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "budget_lines_project_id_fkey";
            columns: ["project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
        ];
      };
      calendar_feed_tokens: {
        Row: {
          created_at: string;
          organization_id: string;
          token: string;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          organization_id: string;
          token?: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          organization_id?: string;
          token?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "calendar_feed_tokens_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      championship_reigns: {
        Row: {
          championship_id: string;
          created_at: string;
          created_by: string | null;
          holder_contact_id: string | null;
          holder_group_id: string | null;
          holder_name: string;
          id: string;
          lost_at: string | null;
          organization_id: string;
          won_at: string;
          won_event_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          championship_id: string;
          created_at?: string;
          created_by?: string | null;
          holder_contact_id?: string | null;
          holder_group_id?: string | null;
          holder_name?: string;
          id?: string;
          lost_at?: string | null;
          organization_id: string;
          won_at?: string;
          won_event_id?: string | null;
        };
        Update: {
          championship_id?: string;
          created_at?: string;
          created_by?: string | null;
          holder_contact_id?: string | null;
          holder_group_id?: string | null;
          holder_name?: string;
          id?: string;
          lost_at?: string | null;
          organization_id?: string;
          won_at?: string;
          won_event_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "championship_reigns_championship_id_fkey";
            columns: ["championship_id"];
            isOneToOne: false;
            referencedRelation: "championships";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "championship_reigns_holder_contact_id_fkey";
            columns: ["holder_contact_id"];
            isOneToOne: false;
            referencedRelation: "crew_contacts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "championship_reigns_holder_group_id_fkey";
            columns: ["holder_group_id"];
            isOneToOne: false;
            referencedRelation: "talent_groups";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "championship_reigns_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "championship_reigns_won_event_id_fkey";
            columns: ["won_event_id"];
            isOneToOne: false;
            referencedRelation: "event_workspaces";
            referencedColumns: ["id"];
          },
        ];
      };
      championships: {
        Row: {
          active: boolean;
          created_at: string;
          holder_contact_id: string | null;
          holder_group_id: string | null;
          id: string;
          name: string;
          notes: string;
          organization_id: string;
          seed_key: string | null;
          sort_order: number;
          updated_at: string;
          won_at: string | null;
          won_event_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          active?: boolean;
          created_at?: string;
          holder_contact_id?: string | null;
          holder_group_id?: string | null;
          id?: string;
          name: string;
          notes?: string;
          organization_id: string;
          seed_key?: string | null;
          sort_order?: number;
          updated_at?: string;
          won_at?: string | null;
          won_event_id?: string | null;
        };
        Update: {
          active?: boolean;
          created_at?: string;
          holder_contact_id?: string | null;
          holder_group_id?: string | null;
          id?: string;
          name?: string;
          notes?: string;
          organization_id?: string;
          seed_key?: string | null;
          sort_order?: number;
          updated_at?: string;
          won_at?: string | null;
          won_event_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "championships_holder_contact_id_fkey";
            columns: ["holder_contact_id"];
            isOneToOne: false;
            referencedRelation: "crew_contacts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "championships_holder_group_id_fkey";
            columns: ["holder_group_id"];
            isOneToOne: false;
            referencedRelation: "talent_groups";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "championships_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "championships_won_event_id_fkey";
            columns: ["won_event_id"];
            isOneToOne: false;
            referencedRelation: "event_workspaces";
            referencedColumns: ["id"];
          },
        ];
      };
      channel_members: {
        Row: {
          channel_id: string;
          created_at: string;
          hidden_at: string | null;
          last_read_at: string | null;
          removed_at: string | null;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          channel_id: string;
          created_at?: string;
          hidden_at?: string | null;
          last_read_at?: string | null;
          removed_at?: string | null;
          user_id: string;
        };
        Update: {
          channel_id?: string;
          created_at?: string;
          hidden_at?: string | null;
          last_read_at?: string | null;
          removed_at?: string | null;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "channel_members_channel_id_fkey";
            columns: ["channel_id"];
            isOneToOne: false;
            referencedRelation: "channels";
            referencedColumns: ["id"];
          },
        ];
      };
      channel_pins: {
        Row: {
          channel_id: string;
          created_at: string;
          message_id: string;
          pinned_by: string;
        };
        ComputedFields: never;
        Insert: {
          channel_id: string;
          created_at?: string;
          message_id: string;
          pinned_by: string;
        };
        Update: {
          channel_id?: string;
          created_at?: string;
          message_id?: string;
          pinned_by?: string;
        };
        Relationships: [
          {
            foreignKeyName: "channel_pins_channel_id_fkey";
            columns: ["channel_id"];
            isOneToOne: false;
            referencedRelation: "channels";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "channel_pins_message_id_fkey";
            columns: ["message_id"];
            isOneToOne: false;
            referencedRelation: "messages";
            referencedColumns: ["id"];
          },
        ];
      };
      channels: {
        Row: {
          created_at: string;
          created_by: string;
          deleted_at: string | null;
          department: string | null;
          event_id: string | null;
          id: string;
          is_test: boolean;
          kind: string;
          name: string;
          organization_id: string;
          project_id: string | null;
          topic: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by: string;
          deleted_at?: string | null;
          department?: string | null;
          event_id?: string | null;
          id?: string;
          is_test?: boolean;
          kind: string;
          name: string;
          organization_id: string;
          project_id?: string | null;
          topic?: string | null;
        };
        Update: {
          created_at?: string;
          created_by?: string;
          deleted_at?: string | null;
          department?: string | null;
          event_id?: string | null;
          id?: string;
          is_test?: boolean;
          kind?: string;
          name?: string;
          organization_id?: string;
          project_id?: string | null;
          topic?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "channels_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "event_workspaces";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "channels_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "channels_project_id_fkey";
            columns: ["project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
        ];
      };
      crew_contact_roles: {
        Row: {
          category: string;
          contact_id: string;
          organization_id: string;
          position: number;
          role: string;
        };
        ComputedFields: never;
        Insert: {
          category: string;
          contact_id: string;
          organization_id: string;
          position: number;
          role?: string;
        };
        Update: {
          category?: string;
          contact_id?: string;
          organization_id?: string;
          position?: number;
          role?: string;
        };
        Relationships: [
          {
            foreignKeyName: "crew_contact_roles_contact_id_fkey";
            columns: ["contact_id"];
            isOneToOne: false;
            referencedRelation: "crew_contacts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "crew_contact_roles_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      crew_contacts: {
        Row: {
          category: string;
          created_at: string;
          created_by: string | null;
          email: string;
          extra_roles: NonNullable<Json>;
          hide_email: boolean;
          hide_phone: boolean;
          id: string;
          linked_user_id: string | null;
          members: string;
          name: string;
          notes: string;
          organization_id: string;
          phone: string;
          role: string;
          seed_key: string | null;
          sort_order: number;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          category: string;
          created_at?: string;
          created_by?: string | null;
          email?: string;
          extra_roles?: NonNullable<Json>;
          hide_email?: boolean;
          hide_phone?: boolean;
          id?: string;
          linked_user_id?: string | null;
          members?: string;
          name: string;
          notes?: string;
          organization_id: string;
          phone?: string;
          role?: string;
          seed_key?: string | null;
          sort_order?: number;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          category?: string;
          created_at?: string;
          created_by?: string | null;
          email?: string;
          extra_roles?: NonNullable<Json>;
          hide_email?: boolean;
          hide_phone?: boolean;
          id?: string;
          linked_user_id?: string | null;
          members?: string;
          name?: string;
          notes?: string;
          organization_id?: string;
          phone?: string;
          role?: string;
          seed_key?: string | null;
          sort_order?: number;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "crew_contacts_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      document_versions: {
        Row: {
          checksum_sha256: string;
          created_at: string;
          created_by: string;
          document_id: string;
          id: string;
          mime: string;
          scan_status: string;
          size_bytes: number;
          storage_path: string;
          version: number;
        };
        ComputedFields: never;
        Insert: {
          checksum_sha256: string;
          created_at?: string;
          created_by: string;
          document_id: string;
          id?: string;
          mime: string;
          scan_status?: string;
          size_bytes: number;
          storage_path: string;
          version: number;
        };
        Update: {
          checksum_sha256?: string;
          created_at?: string;
          created_by?: string;
          document_id?: string;
          id?: string;
          mime?: string;
          scan_status?: string;
          size_bytes?: number;
          storage_path?: string;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "document_versions_document_id_fkey";
            columns: ["document_id"];
            isOneToOne: false;
            referencedRelation: "documents";
            referencedColumns: ["id"];
          },
        ];
      };
      documents: {
        Row: {
          archived_at: string | null;
          created_at: string;
          current_version: number;
          deleted_at: string | null;
          id: string;
          kind: string;
          name: string;
          offline_approved: boolean;
          project_id: string;
          sensitivity: Database["public"]["Enums"]["document_sensitivity"];
          updated_at: string;
          uploaded_by: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          created_at?: string;
          current_version?: number;
          deleted_at?: string | null;
          id?: string;
          kind?: string;
          name: string;
          offline_approved?: boolean;
          project_id: string;
          sensitivity?: Database["public"]["Enums"]["document_sensitivity"];
          updated_at?: string;
          uploaded_by: string;
        };
        Update: {
          archived_at?: string | null;
          created_at?: string;
          current_version?: number;
          deleted_at?: string | null;
          id?: string;
          kind?: string;
          name?: string;
          offline_approved?: boolean;
          project_id?: string;
          sensitivity?: Database["public"]["Enums"]["document_sensitivity"];
          updated_at?: string;
          uploaded_by?: string;
        };
        Relationships: [
          {
            foreignKeyName: "documents_project_id_fkey";
            columns: ["project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
        ];
      };
      event_crew: {
        Row: {
          contact_id: string | null;
          created_at: string;
          department: string;
          event_id: string;
          extra: NonNullable<Json>;
          from_template: boolean;
          group_id: string | null;
          id: string;
          name: string;
          note: string;
          organization_id: string;
          person_ref: string;
          role: string;
          share_contact: boolean;
          sort_order: number;
          tier: string;
          updated_at: string;
          user_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          contact_id?: string | null;
          created_at?: string;
          department?: string;
          event_id: string;
          extra?: NonNullable<Json>;
          from_template?: boolean;
          group_id?: string | null;
          id: string;
          name?: string;
          note?: string;
          organization_id: string;
          person_ref: string;
          role?: string;
          share_contact?: boolean;
          sort_order?: number;
          tier?: string;
          updated_at?: string;
          user_id?: string | null;
        };
        Update: {
          contact_id?: string | null;
          created_at?: string;
          department?: string;
          event_id?: string;
          extra?: NonNullable<Json>;
          from_template?: boolean;
          group_id?: string | null;
          id?: string;
          name?: string;
          note?: string;
          organization_id?: string;
          person_ref?: string;
          role?: string;
          share_contact?: boolean;
          sort_order?: number;
          tier?: string;
          updated_at?: string;
          user_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "event_crew_contact_id_fkey";
            columns: ["contact_id"];
            isOneToOne: false;
            referencedRelation: "crew_contacts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "event_crew_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "event_workspaces";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "event_crew_group_id_fkey";
            columns: ["group_id"];
            isOneToOne: false;
            referencedRelation: "talent_groups";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "event_crew_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      event_financials: {
        Row: {
          budget: NonNullable<Json>;
          contract_terms: NonNullable<Json>;
          event_id: string;
          organization_id: string;
          travel_costs: NonNullable<Json>;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          budget?: NonNullable<Json>;
          contract_terms?: NonNullable<Json>;
          event_id: string;
          organization_id: string;
          travel_costs?: NonNullable<Json>;
          updated_at?: string;
        };
        Update: {
          budget?: NonNullable<Json>;
          contract_terms?: NonNullable<Json>;
          event_id?: string;
          organization_id?: string;
          travel_costs?: NonNullable<Json>;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "event_financials_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: true;
            referencedRelation: "event_workspaces";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "event_financials_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      event_logistics_attachments: {
        Row: {
          archived_at: string | null;
          archived_by: string | null;
          attachment_type: string;
          contact_id: string | null;
          created_at: string;
          event_id: string;
          file_id: string;
          id: string;
          label: string;
          organization_id: string;
          travel_id: string | null;
          updated_at: string;
          uploaded_by: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          archived_by?: string | null;
          attachment_type?: string;
          contact_id?: string | null;
          created_at?: string;
          event_id: string;
          file_id: string;
          id?: string;
          label?: string;
          organization_id: string;
          travel_id?: string | null;
          updated_at?: string;
          uploaded_by: string;
        };
        Update: {
          archived_at?: string | null;
          archived_by?: string | null;
          attachment_type?: string;
          contact_id?: string | null;
          created_at?: string;
          event_id?: string;
          file_id?: string;
          id?: string;
          label?: string;
          organization_id?: string;
          travel_id?: string | null;
          updated_at?: string;
          uploaded_by?: string;
        };
        Relationships: [
          {
            foreignKeyName: "logistics_attachments_contact_fk";
            columns: ["contact_id"];
            isOneToOne: false;
            referencedRelation: "crew_contacts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "logistics_attachments_event_fk";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "event_workspaces";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "logistics_attachments_file_fk";
            columns: ["file_id"];
            isOneToOne: false;
            referencedRelation: "project_files";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "logistics_attachments_org_fk";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "logistics_attachments_travel_fk";
            columns: ["event_id", "travel_id"];
            isOneToOne: false;
            referencedRelation: "event_travel";
            referencedColumns: ["event_id", "id"];
          },
        ];
      };
      event_logistics_state: {
        Row: {
          event_id: string;
          organization_id: string;
          updated_at: string;
          updated_by: string | null;
          version: number;
        };
        ComputedFields: never;
        Insert: {
          event_id: string;
          organization_id: string;
          updated_at?: string;
          updated_by?: string | null;
          version?: number;
        };
        Update: {
          event_id?: string;
          organization_id?: string;
          updated_at?: string;
          updated_by?: string | null;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "event_logistics_state_event_fk";
            columns: ["event_id"];
            isOneToOne: true;
            referencedRelation: "event_workspaces";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "event_logistics_state_org_fk";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      event_match_participants: {
        Row: {
          champion: boolean;
          crew_id: string | null;
          event_id: string;
          extra: NonNullable<Json>;
          id: string;
          match_id: string;
          name: string;
          side: number;
          sort_order: number;
        };
        ComputedFields: never;
        Insert: {
          champion?: boolean;
          crew_id?: string | null;
          event_id: string;
          extra?: NonNullable<Json>;
          id: string;
          match_id: string;
          name?: string;
          side?: number;
          sort_order?: number;
        };
        Update: {
          champion?: boolean;
          crew_id?: string | null;
          event_id?: string;
          extra?: NonNullable<Json>;
          id?: string;
          match_id?: string;
          name?: string;
          side?: number;
          sort_order?: number;
        };
        Relationships: [
          {
            foreignKeyName: "event_match_participants_event_id_crew_id_fkey";
            columns: ["event_id", "crew_id"];
            isOneToOne: false;
            referencedRelation: "event_crew";
            referencedColumns: ["event_id", "id"];
          },
          {
            foreignKeyName: "event_match_participants_event_id_match_id_fkey";
            columns: ["event_id", "match_id"];
            isOneToOne: false;
            referencedRelation: "event_matches";
            referencedColumns: ["event_id", "id"];
          },
        ];
      };
      event_matches: {
        Row: {
          championship: string;
          championship_id: string | null;
          event_id: string;
          extra: NonNullable<Json>;
          id: string;
          kind: string;
          match_type: string;
          minutes: number | null;
          notes: string;
          producer_crew_id: string | null;
          result: string;
          sort_order: number;
          status: string;
          stipulation: string;
          time: string;
          title: string;
        };
        ComputedFields: never;
        Insert: {
          championship?: string;
          championship_id?: string | null;
          event_id: string;
          extra?: NonNullable<Json>;
          id: string;
          kind?: string;
          match_type?: string;
          minutes?: number | null;
          notes?: string;
          producer_crew_id?: string | null;
          result?: string;
          sort_order?: number;
          status?: string;
          stipulation?: string;
          time?: string;
          title?: string;
        };
        Update: {
          championship?: string;
          championship_id?: string | null;
          event_id?: string;
          extra?: NonNullable<Json>;
          id?: string;
          kind?: string;
          match_type?: string;
          minutes?: number | null;
          notes?: string;
          producer_crew_id?: string | null;
          result?: string;
          sort_order?: number;
          status?: string;
          stipulation?: string;
          time?: string;
          title?: string;
        };
        Relationships: [
          {
            foreignKeyName: "event_matches_championship_id_fkey";
            columns: ["championship_id"];
            isOneToOne: false;
            referencedRelation: "championships";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "event_matches_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "event_workspaces";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "event_matches_event_id_producer_crew_id_fkey";
            columns: ["event_id", "producer_crew_id"];
            isOneToOne: false;
            referencedRelation: "event_crew";
            referencedColumns: ["event_id", "id"];
          },
        ];
      };
      event_notes: {
        Row: {
          author_user_id: string | null;
          body: string;
          created_at: string;
          deleted_at: string | null;
          event_id: string;
          id: string;
          organization_id: string;
          pinned: boolean;
          source_channel_id: string | null;
          source_message_id: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          author_user_id?: string | null;
          body: string;
          created_at?: string;
          deleted_at?: string | null;
          event_id: string;
          id?: string;
          organization_id: string;
          pinned?: boolean;
          source_channel_id?: string | null;
          source_message_id?: string | null;
          updated_at?: string;
        };
        Update: {
          author_user_id?: string | null;
          body?: string;
          created_at?: string;
          deleted_at?: string | null;
          event_id?: string;
          id?: string;
          organization_id?: string;
          pinned?: boolean;
          source_channel_id?: string | null;
          source_message_id?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "event_notes_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "event_workspaces";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "event_notes_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "event_notes_source_channel_id_fkey";
            columns: ["source_channel_id"];
            isOneToOne: false;
            referencedRelation: "channels";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "event_notes_source_message_id_fkey";
            columns: ["source_message_id"];
            isOneToOne: false;
            referencedRelation: "messages";
            referencedColumns: ["id"];
          },
        ];
      };
      event_person_logistics: {
        Row: {
          accessibility_notes: string;
          booking_name: string;
          booking_references: string;
          confirmation_status: string;
          contact_id: string;
          credentials: string;
          curfew: string;
          departure: string;
          dietary_notes: string;
          driver: string;
          event_id: string;
          flights: string;
          green_room: string;
          guest_list_notes: string;
          home_airport: string;
          hotel_check_in: string;
          hotel_check_out: string;
          hotel_name: string;
          id: string;
          internal_follow_up: string;
          liaison_user_id: string | null;
          local_transport: string;
          meals: string;
          media_call: string;
          organization_id: string;
          parking: string;
          pickup: string;
          rail: string;
          rehearsal: string;
          response_deadline: string;
          rider_notes: string;
          rooming: string;
          soundcheck: string;
          stage_call: string;
          updated_at: string;
          updated_by: string | null;
          version: number;
          walkthrough: string;
        };
        ComputedFields: never;
        Insert: {
          accessibility_notes?: string;
          booking_name?: string;
          booking_references?: string;
          confirmation_status?: string;
          contact_id: string;
          credentials?: string;
          curfew?: string;
          departure?: string;
          dietary_notes?: string;
          driver?: string;
          event_id: string;
          flights?: string;
          green_room?: string;
          guest_list_notes?: string;
          home_airport?: string;
          hotel_check_in?: string;
          hotel_check_out?: string;
          hotel_name?: string;
          id?: string;
          internal_follow_up?: string;
          liaison_user_id?: string | null;
          local_transport?: string;
          meals?: string;
          media_call?: string;
          organization_id: string;
          parking?: string;
          pickup?: string;
          rail?: string;
          rehearsal?: string;
          response_deadline?: string;
          rider_notes?: string;
          rooming?: string;
          soundcheck?: string;
          stage_call?: string;
          updated_at?: string;
          updated_by?: string | null;
          version?: number;
          walkthrough?: string;
        };
        Update: {
          accessibility_notes?: string;
          booking_name?: string;
          booking_references?: string;
          confirmation_status?: string;
          contact_id?: string;
          credentials?: string;
          curfew?: string;
          departure?: string;
          dietary_notes?: string;
          driver?: string;
          event_id?: string;
          flights?: string;
          green_room?: string;
          guest_list_notes?: string;
          home_airport?: string;
          hotel_check_in?: string;
          hotel_check_out?: string;
          hotel_name?: string;
          id?: string;
          internal_follow_up?: string;
          liaison_user_id?: string | null;
          local_transport?: string;
          meals?: string;
          media_call?: string;
          organization_id?: string;
          parking?: string;
          pickup?: string;
          rail?: string;
          rehearsal?: string;
          response_deadline?: string;
          rider_notes?: string;
          rooming?: string;
          soundcheck?: string;
          stage_call?: string;
          updated_at?: string;
          updated_by?: string | null;
          version?: number;
          walkthrough?: string;
        };
        Relationships: [
          {
            foreignKeyName: "event_logistics_contact_fk";
            columns: ["contact_id"];
            isOneToOne: false;
            referencedRelation: "crew_contacts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "event_logistics_event_fk";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "event_workspaces";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "event_logistics_org_fk";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      event_positions: {
        Row: {
          crew_id: string;
          event_id: string;
          position: string;
          sort_order: number;
        };
        ComputedFields: never;
        Insert: {
          crew_id: string;
          event_id: string;
          position: string;
          sort_order?: number;
        };
        Update: {
          crew_id?: string;
          event_id?: string;
          position?: string;
          sort_order?: number;
        };
        Relationships: [
          {
            foreignKeyName: "event_positions_event_id_crew_id_fkey";
            columns: ["event_id", "crew_id"];
            isOneToOne: false;
            referencedRelation: "event_crew";
            referencedColumns: ["event_id", "id"];
          },
        ];
      };
      event_readiness_templates: {
        Row: {
          active: boolean;
          created_at: string;
          event_type: string;
          id: string;
          organization_id: string;
          phase: string;
          position: number;
          task: string;
          template_key: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          active?: boolean;
          created_at?: string;
          event_type: string;
          id?: string;
          organization_id: string;
          phase: string;
          position: number;
          task: string;
          template_key: string;
          updated_at?: string;
        };
        Update: {
          active?: boolean;
          created_at?: string;
          event_type?: string;
          id?: string;
          organization_id?: string;
          phase?: string;
          position?: number;
          task?: string;
          template_key?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "event_readiness_templates_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      event_shares: {
        Row: {
          data: NonNullable<Json>;
          event_id: string;
          organization_id: string;
          tier: string;
          updated_at: string;
          user_id: string;
          version: number;
        };
        ComputedFields: never;
        Insert: {
          data: NonNullable<Json>;
          event_id: string;
          organization_id: string;
          tier: string;
          updated_at?: string;
          user_id: string;
          version?: number;
        };
        Update: {
          data?: NonNullable<Json>;
          event_id?: string;
          organization_id?: string;
          tier?: string;
          updated_at?: string;
          user_id?: string;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "event_shares_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "event_workspaces";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "event_shares_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      event_task_assignees: {
        Row: {
          event_id: string;
          person_ref: string;
          sort_order: number;
          task_id: string;
          user_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          event_id: string;
          person_ref: string;
          sort_order?: number;
          task_id: string;
          user_id?: string | null;
        };
        Update: {
          event_id?: string;
          person_ref?: string;
          sort_order?: number;
          task_id?: string;
          user_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "event_task_assignees_event_id_task_id_fkey";
            columns: ["event_id", "task_id"];
            isOneToOne: false;
            referencedRelation: "event_tasks";
            referencedColumns: ["event_id", "id"];
          },
        ];
      };
      event_task_comments: {
        Row: {
          at: string;
          author: string;
          body: string;
          event_id: string;
          extra: NonNullable<Json>;
          id: string;
          sort_order: number;
          task_id: string;
        };
        ComputedFields: never;
        Insert: {
          at?: string;
          author?: string;
          body?: string;
          event_id: string;
          extra?: NonNullable<Json>;
          id: string;
          sort_order?: number;
          task_id: string;
        };
        Update: {
          at?: string;
          author?: string;
          body?: string;
          event_id?: string;
          extra?: NonNullable<Json>;
          id?: string;
          sort_order?: number;
          task_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "event_task_comments_event_id_task_id_fkey";
            columns: ["event_id", "task_id"];
            isOneToOne: false;
            referencedRelation: "event_tasks";
            referencedColumns: ["event_id", "id"];
          },
        ];
      };
      event_tasks: {
        Row: {
          app_updated_at: string | null;
          assignee: string;
          audience: string;
          completed_at: string | null;
          completed_by: string | null;
          completed_by_name: string | null;
          department: string;
          due_date: string | null;
          end_time: string;
          event_id: string;
          extra: NonNullable<Json>;
          id: string;
          kind: string | null;
          priority: string | null;
          private_notes: string;
          public_details: string;
          sort_order: number;
          source_channel_id: string | null;
          source_message_id: string | null;
          status: string;
          template_key: string | null;
          time: string;
          title: string;
          version: number;
        };
        ComputedFields: never;
        Insert: {
          app_updated_at?: string | null;
          assignee?: string;
          audience?: string;
          completed_at?: string | null;
          completed_by?: string | null;
          completed_by_name?: string | null;
          department?: string;
          due_date?: string | null;
          end_time?: string;
          event_id: string;
          extra?: NonNullable<Json>;
          id: string;
          kind?: string | null;
          priority?: string | null;
          private_notes?: string;
          public_details?: string;
          sort_order?: number;
          source_channel_id?: string | null;
          source_message_id?: string | null;
          status?: string;
          template_key?: string | null;
          time?: string;
          title?: string;
          version?: number;
        };
        Update: {
          app_updated_at?: string | null;
          assignee?: string;
          audience?: string;
          completed_at?: string | null;
          completed_by?: string | null;
          completed_by_name?: string | null;
          department?: string;
          due_date?: string | null;
          end_time?: string;
          event_id?: string;
          extra?: NonNullable<Json>;
          id?: string;
          kind?: string | null;
          priority?: string | null;
          private_notes?: string;
          public_details?: string;
          sort_order?: number;
          source_channel_id?: string | null;
          source_message_id?: string | null;
          status?: string;
          template_key?: string | null;
          time?: string;
          title?: string;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "event_tasks_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "event_workspaces";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "event_tasks_source_channel_id_fkey";
            columns: ["source_channel_id"];
            isOneToOne: false;
            referencedRelation: "channels";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "event_tasks_source_message_id_fkey";
            columns: ["source_message_id"];
            isOneToOne: false;
            referencedRelation: "messages";
            referencedColumns: ["id"];
          },
        ];
      };
      event_travel: {
        Row: {
          assigned_contact_id: string | null;
          assigned_person_ref: string | null;
          assigned_user_id: string | null;
          audience: string;
          booked: boolean;
          detail: string;
          event_id: string;
          expense_item_id: string | null;
          expense_report_id: string | null;
          extra: NonNullable<Json>;
          id: string;
          kind: string;
          label: string;
          liaison_user_id: string | null;
          sort_order: number;
          status: string;
          who: string;
        };
        ComputedFields: never;
        Insert: {
          assigned_contact_id?: string | null;
          assigned_person_ref?: string | null;
          assigned_user_id?: string | null;
          audience?: string;
          booked?: boolean;
          detail?: string;
          event_id: string;
          expense_item_id?: string | null;
          expense_report_id?: string | null;
          extra?: NonNullable<Json>;
          id: string;
          kind?: string;
          label?: string;
          liaison_user_id?: string | null;
          sort_order?: number;
          status?: string;
          who?: string;
        };
        Update: {
          assigned_contact_id?: string | null;
          assigned_person_ref?: string | null;
          assigned_user_id?: string | null;
          audience?: string;
          booked?: boolean;
          detail?: string;
          event_id?: string;
          expense_item_id?: string | null;
          expense_report_id?: string | null;
          extra?: NonNullable<Json>;
          id?: string;
          kind?: string;
          label?: string;
          liaison_user_id?: string | null;
          sort_order?: number;
          status?: string;
          who?: string;
        };
        Relationships: [
          {
            foreignKeyName: "event_travel_contact_fk";
            columns: ["assigned_contact_id"];
            isOneToOne: false;
            referencedRelation: "crew_contacts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "event_travel_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "event_workspaces";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "event_travel_expense_item_fk";
            columns: ["expense_item_id"];
            isOneToOne: false;
            referencedRelation: "expense_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "event_travel_expense_report_fk";
            columns: ["expense_report_id"];
            isOneToOne: false;
            referencedRelation: "expense_reports";
            referencedColumns: ["id"];
          },
        ];
      };
      event_workspaces: {
        Row: {
          created_at: string;
          data: NonNullable<Json>;
          id: string;
          is_test: boolean;
          organization_id: string;
          updated_at: string;
          updated_by: string | null;
          venue_id: string | null;
          version: number;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          data: NonNullable<Json>;
          id: string;
          is_test?: boolean;
          organization_id: string;
          updated_at?: string;
          updated_by?: string | null;
          venue_id?: string | null;
          version?: number;
        };
        Update: {
          created_at?: string;
          data?: NonNullable<Json>;
          id?: string;
          is_test?: boolean;
          organization_id?: string;
          updated_at?: string;
          updated_by?: string | null;
          venue_id?: string | null;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "event_workspaces_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "event_workspaces_venue_id_fkey";
            columns: ["venue_id"];
            isOneToOne: false;
            referencedRelation: "venues";
            referencedColumns: ["id"];
          },
        ];
      };
      expense_actions: {
        Row: {
          action: string;
          actor_user_id: string;
          created_at: string;
          from_status: string | null;
          id: string;
          note: string;
          organization_id: string;
          report_id: string;
          self_approval: boolean;
          to_status: string | null;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          actor_user_id: string;
          created_at?: string;
          from_status?: string | null;
          id?: string;
          note?: string;
          organization_id: string;
          report_id: string;
          self_approval?: boolean;
          to_status?: string | null;
        };
        Update: {
          action?: string;
          actor_user_id?: string;
          created_at?: string;
          from_status?: string | null;
          id?: string;
          note?: string;
          organization_id?: string;
          report_id?: string;
          self_approval?: boolean;
          to_status?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "expense_actions_org_fk";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "expense_actions_report_fk";
            columns: ["report_id"];
            isOneToOne: false;
            referencedRelation: "expense_reports";
            referencedColumns: ["id"];
          },
        ];
      };
      expense_attachments: {
        Row: {
          archived_at: string | null;
          archived_by: string | null;
          attachment_type: string;
          created_at: string;
          file_id: string;
          id: string;
          item_id: string | null;
          label: string;
          organization_id: string;
          report_id: string;
          updated_at: string;
          uploaded_by: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          archived_by?: string | null;
          attachment_type?: string;
          created_at?: string;
          file_id: string;
          id?: string;
          item_id?: string | null;
          label?: string;
          organization_id: string;
          report_id: string;
          updated_at?: string;
          uploaded_by: string;
        };
        Update: {
          archived_at?: string | null;
          archived_by?: string | null;
          attachment_type?: string;
          created_at?: string;
          file_id?: string;
          id?: string;
          item_id?: string | null;
          label?: string;
          organization_id?: string;
          report_id?: string;
          updated_at?: string;
          uploaded_by?: string;
        };
        Relationships: [
          {
            foreignKeyName: "expense_attachments_file_fk";
            columns: ["file_id"];
            isOneToOne: false;
            referencedRelation: "project_files";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "expense_attachments_item_fk";
            columns: ["item_id"];
            isOneToOne: false;
            referencedRelation: "expense_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "expense_attachments_org_fk";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "expense_attachments_report_fk";
            columns: ["report_id"];
            isOneToOne: false;
            referencedRelation: "expense_reports";
            referencedColumns: ["id"];
          },
        ];
      };
      expense_items: {
        Row: {
          amount_minor: number;
          beneficiary_contact_id: string | null;
          category: string;
          created_at: string;
          description: string;
          expense_date: string;
          id: string;
          merchant: string;
          missing_receipt_explanation: string;
          organization_id: string;
          payment_source: string;
          receipt_file_id: string | null;
          report_id: string;
          travel_reference: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          amount_minor: number;
          beneficiary_contact_id?: string | null;
          category: string;
          created_at?: string;
          description?: string;
          expense_date: string;
          id?: string;
          merchant?: string;
          missing_receipt_explanation?: string;
          organization_id: string;
          payment_source?: string;
          receipt_file_id?: string | null;
          report_id: string;
          travel_reference?: string | null;
          updated_at?: string;
        };
        Update: {
          amount_minor?: number;
          beneficiary_contact_id?: string | null;
          category?: string;
          created_at?: string;
          description?: string;
          expense_date?: string;
          id?: string;
          merchant?: string;
          missing_receipt_explanation?: string;
          organization_id?: string;
          payment_source?: string;
          receipt_file_id?: string | null;
          report_id?: string;
          travel_reference?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "expense_items_beneficiary_fk";
            columns: ["beneficiary_contact_id"];
            isOneToOne: false;
            referencedRelation: "crew_contacts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "expense_items_org_fk";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "expense_items_receipt_fk";
            columns: ["receipt_file_id"];
            isOneToOne: false;
            referencedRelation: "project_files";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "expense_items_report_fk";
            columns: ["report_id"];
            isOneToOne: false;
            referencedRelation: "expense_reports";
            referencedColumns: ["id"];
          },
        ];
      };
      expense_reports: {
        Row: {
          approved_at: string | null;
          approved_by: string | null;
          archived_at: string | null;
          archived_by: string | null;
          created_at: string;
          created_by: string;
          currency: string;
          event_id: string | null;
          ever_submitted: boolean;
          id: string;
          organization_id: string;
          paid_at: string | null;
          paid_by: string | null;
          payee_contact_id: string | null;
          payment_reference: string;
          purpose: string;
          report_kind: string;
          status: string;
          submitted_at: string | null;
          title: string;
          total_minor: number;
          updated_at: string;
          vendor_name: string;
          version: number;
        };
        ComputedFields: never;
        Insert: {
          approved_at?: string | null;
          approved_by?: string | null;
          archived_at?: string | null;
          archived_by?: string | null;
          created_at?: string;
          created_by: string;
          currency?: string;
          event_id?: string | null;
          ever_submitted?: boolean;
          id?: string;
          organization_id: string;
          paid_at?: string | null;
          paid_by?: string | null;
          payee_contact_id?: string | null;
          payment_reference?: string;
          purpose?: string;
          report_kind?: string;
          status?: string;
          submitted_at?: string | null;
          title: string;
          total_minor?: number;
          updated_at?: string;
          vendor_name?: string;
          version?: number;
        };
        Update: {
          approved_at?: string | null;
          approved_by?: string | null;
          archived_at?: string | null;
          archived_by?: string | null;
          created_at?: string;
          created_by?: string;
          currency?: string;
          event_id?: string | null;
          ever_submitted?: boolean;
          id?: string;
          organization_id?: string;
          paid_at?: string | null;
          paid_by?: string | null;
          payee_contact_id?: string | null;
          payment_reference?: string;
          purpose?: string;
          report_kind?: string;
          status?: string;
          submitted_at?: string | null;
          title?: string;
          total_minor?: number;
          updated_at?: string;
          vendor_name?: string;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "expense_reports_event_fk";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "event_workspaces";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "expense_reports_org_fk";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "expense_reports_payee_fk";
            columns: ["payee_contact_id"];
            isOneToOne: false;
            referencedRelation: "crew_contacts";
            referencedColumns: ["id"];
          },
        ];
      };
      extraction_runs: {
        Row: {
          created_at: string;
          document_version_id: string | null;
          error_code: string | null;
          error_message: string | null;
          event_id: string | null;
          file_id: string | null;
          id: string;
          model: string | null;
          project_id: string | null;
          raw_response: Json | null;
          requested_by: string;
          reviewed_at: string | null;
          reviewed_by: string | null;
          status: Database["public"]["Enums"]["extraction_status"];
          updated_at: string;
          usage: Json | null;
          version: number;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          document_version_id?: string | null;
          error_code?: string | null;
          error_message?: string | null;
          event_id?: string | null;
          file_id?: string | null;
          id?: string;
          model?: string | null;
          project_id?: string | null;
          raw_response?: Json | null;
          requested_by: string;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          status?: Database["public"]["Enums"]["extraction_status"];
          updated_at?: string;
          usage?: Json | null;
          version?: number;
        };
        Update: {
          created_at?: string;
          document_version_id?: string | null;
          error_code?: string | null;
          error_message?: string | null;
          event_id?: string | null;
          file_id?: string | null;
          id?: string;
          model?: string | null;
          project_id?: string | null;
          raw_response?: Json | null;
          requested_by?: string;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          status?: Database["public"]["Enums"]["extraction_status"];
          updated_at?: string;
          usage?: Json | null;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "extraction_runs_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "event_workspaces";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "extraction_runs_file_id_fkey";
            columns: ["file_id"];
            isOneToOne: false;
            referencedRelation: "project_files";
            referencedColumns: ["id"];
          },
        ];
      };
      extraction_suggestions: {
        Row: {
          confidence: number | null;
          decided_at: string | null;
          decided_by: string | null;
          decision: string | null;
          extraction_run_id: string;
          field_path: string;
          id: string;
          normalized_value: NonNullable<Json>;
          original_value: NonNullable<Json>;
          source_page: number | null;
        };
        ComputedFields: never;
        Insert: {
          confidence?: number | null;
          decided_at?: string | null;
          decided_by?: string | null;
          decision?: string | null;
          extraction_run_id: string;
          field_path: string;
          id?: string;
          normalized_value: NonNullable<Json>;
          original_value: NonNullable<Json>;
          source_page?: number | null;
        };
        Update: {
          confidence?: number | null;
          decided_at?: string | null;
          decided_by?: string | null;
          decision?: string | null;
          extraction_run_id?: string;
          field_path?: string;
          id?: string;
          normalized_value?: NonNullable<Json>;
          original_value?: NonNullable<Json>;
          source_page?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "extraction_suggestions_extraction_run_id_fkey";
            columns: ["extraction_run_id"];
            isOneToOne: false;
            referencedRelation: "extraction_runs";
            referencedColumns: ["id"];
          },
        ];
      };
      file_access_chain_heads: {
        Row: {
          last_hash: string | null;
          last_position: number;
          organization_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          last_hash?: string | null;
          last_position?: number;
          organization_id: string;
          updated_at?: string;
        };
        Update: {
          last_hash?: string | null;
          last_position?: number;
          organization_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "file_access_chain_heads_org_fk";
            columns: ["organization_id"];
            isOneToOne: true;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      invitations: {
        Row: {
          accepted_at: string | null;
          created_at: string;
          email: string;
          expires_at: string;
          id: string;
          invited_by: string;
          organization_id: string;
          revoked_at: string | null;
          role: Database["public"]["Enums"]["app_role"];
          token_hash: string;
        };
        ComputedFields: never;
        Insert: {
          accepted_at?: string | null;
          created_at?: string;
          email: string;
          expires_at: string;
          id?: string;
          invited_by: string;
          organization_id: string;
          revoked_at?: string | null;
          role: Database["public"]["Enums"]["app_role"];
          token_hash: string;
        };
        Update: {
          accepted_at?: string | null;
          created_at?: string;
          email?: string;
          expires_at?: string;
          id?: string;
          invited_by?: string;
          organization_id?: string;
          revoked_at?: string | null;
          role?: Database["public"]["Enums"]["app_role"];
          token_hash?: string;
        };
        Relationships: [
          {
            foreignKeyName: "invitations_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      message_attachments: {
        Row: {
          channel_id: string;
          checksum_sha256: string;
          client_mutation_id: string;
          created_at: string;
          id: string;
          message_id: string | null;
          mime: string;
          organization_id: string;
          original_filename: string;
          size_bytes: number;
          status: string;
          storage_path: string;
          updated_at: string;
          uploaded_by: string;
        };
        ComputedFields: never;
        Insert: {
          channel_id: string;
          checksum_sha256: string;
          client_mutation_id: string;
          created_at?: string;
          id?: string;
          message_id?: string | null;
          mime: string;
          organization_id: string;
          original_filename: string;
          size_bytes: number;
          status?: string;
          storage_path: string;
          updated_at?: string;
          uploaded_by: string;
        };
        Update: {
          channel_id?: string;
          checksum_sha256?: string;
          client_mutation_id?: string;
          created_at?: string;
          id?: string;
          message_id?: string | null;
          mime?: string;
          organization_id?: string;
          original_filename?: string;
          size_bytes?: number;
          status?: string;
          storage_path?: string;
          updated_at?: string;
          uploaded_by?: string;
        };
        Relationships: [
          {
            foreignKeyName: "message_attachments_channel_id_fkey";
            columns: ["channel_id"];
            isOneToOne: false;
            referencedRelation: "channels";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "message_attachments_message_id_fkey";
            columns: ["message_id"];
            isOneToOne: false;
            referencedRelation: "messages";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "message_attachments_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      message_drafts: {
        Row: {
          body: string;
          channel_id: string;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          body?: string;
          channel_id: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          body?: string;
          channel_id?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "message_drafts_channel_id_fkey";
            columns: ["channel_id"];
            isOneToOne: false;
            referencedRelation: "channels";
            referencedColumns: ["id"];
          },
        ];
      };
      message_mentions: {
        Row: {
          created_at: string;
          message_id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          message_id: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          message_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "message_mentions_message_id_fkey";
            columns: ["message_id"];
            isOneToOne: false;
            referencedRelation: "messages";
            referencedColumns: ["id"];
          },
        ];
      };
      message_reactions: {
        Row: {
          channel_id: string;
          created_at: string;
          emoji: string;
          message_id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          channel_id: string;
          created_at?: string;
          emoji: string;
          message_id: string;
          user_id?: string;
        };
        Update: {
          channel_id?: string;
          created_at?: string;
          emoji?: string;
          message_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "message_reactions_channel_id_fkey";
            columns: ["channel_id"];
            isOneToOne: false;
            referencedRelation: "channels";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "message_reactions_message_id_fkey";
            columns: ["message_id"];
            isOneToOne: false;
            referencedRelation: "messages";
            referencedColumns: ["id"];
          },
        ];
      };
      messages: {
        Row: {
          author_user_id: string;
          body: string;
          channel_id: string;
          client_mutation_id: string | null;
          created_at: string;
          deleted_at: string | null;
          edited_at: string | null;
          id: string;
          kind: string;
          metadata: Json | null;
          reply_to_message_id: string | null;
          version: number;
        };
        ComputedFields: never;
        Insert: {
          author_user_id: string;
          body: string;
          channel_id: string;
          client_mutation_id?: string | null;
          created_at?: string;
          deleted_at?: string | null;
          edited_at?: string | null;
          id?: string;
          kind?: string;
          metadata?: Json | null;
          reply_to_message_id?: string | null;
          version?: number;
        };
        Update: {
          author_user_id?: string;
          body?: string;
          channel_id?: string;
          client_mutation_id?: string | null;
          created_at?: string;
          deleted_at?: string | null;
          edited_at?: string | null;
          id?: string;
          kind?: string;
          metadata?: Json | null;
          reply_to_message_id?: string | null;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "messages_channel_id_fkey";
            columns: ["channel_id"];
            isOneToOne: false;
            referencedRelation: "channels";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "messages_reply_to_message_id_fkey";
            columns: ["reply_to_message_id"];
            isOneToOne: false;
            referencedRelation: "messages";
            referencedColumns: ["id"];
          },
        ];
      };
      notification_deliveries: {
        Row: {
          attempt_count: number;
          channel: Database["public"]["Enums"]["notification_channel"];
          created_at: string;
          delivered_at: string | null;
          id: string;
          idempotency_key: string;
          last_error: string | null;
          next_attempt_at: string | null;
          notification_id: string;
          provider_message_id: string | null;
          status: Database["public"]["Enums"]["delivery_status"];
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          attempt_count?: number;
          channel: Database["public"]["Enums"]["notification_channel"];
          created_at?: string;
          delivered_at?: string | null;
          id?: string;
          idempotency_key: string;
          last_error?: string | null;
          next_attempt_at?: string | null;
          notification_id: string;
          provider_message_id?: string | null;
          status?: Database["public"]["Enums"]["delivery_status"];
          updated_at?: string;
        };
        Update: {
          attempt_count?: number;
          channel?: Database["public"]["Enums"]["notification_channel"];
          created_at?: string;
          delivered_at?: string | null;
          id?: string;
          idempotency_key?: string;
          last_error?: string | null;
          next_attempt_at?: string | null;
          notification_id?: string;
          provider_message_id?: string | null;
          status?: Database["public"]["Enums"]["delivery_status"];
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "notification_deliveries_notification_id_fkey";
            columns: ["notification_id"];
            isOneToOne: false;
            referencedRelation: "notifications";
            referencedColumns: ["id"];
          },
        ];
      };
      notification_preferences: {
        Row: {
          preferences: NonNullable<Json>;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          preferences?: NonNullable<Json>;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          preferences?: NonNullable<Json>;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      notifications: {
        Row: {
          actor_user_id: string | null;
          body: string;
          created_at: string;
          event_id: string | null;
          file_id: string | null;
          id: string;
          kind: string | null;
          link_path: string | null;
          organization_id: string;
          project_id: string | null;
          push_sent_at: string | null;
          read_at: string | null;
          recipient_user_id: string;
          source_id: string | null;
          title: string;
          urgent: boolean;
        };
        ComputedFields: never;
        Insert: {
          actor_user_id?: string | null;
          body: string;
          created_at?: string;
          event_id?: string | null;
          file_id?: string | null;
          id?: string;
          kind?: string | null;
          link_path?: string | null;
          organization_id: string;
          project_id?: string | null;
          push_sent_at?: string | null;
          read_at?: string | null;
          recipient_user_id: string;
          source_id?: string | null;
          title: string;
          urgent?: boolean;
        };
        Update: {
          actor_user_id?: string | null;
          body?: string;
          created_at?: string;
          event_id?: string | null;
          file_id?: string | null;
          id?: string;
          kind?: string | null;
          link_path?: string | null;
          organization_id?: string;
          project_id?: string | null;
          push_sent_at?: string | null;
          read_at?: string | null;
          recipient_user_id?: string;
          source_id?: string | null;
          title?: string;
          urgent?: boolean;
        };
        Relationships: [
          {
            foreignKeyName: "notifications_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "event_workspaces";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "notifications_file_id_fkey";
            columns: ["file_id"];
            isOneToOne: false;
            referencedRelation: "project_files";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "notifications_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "notifications_project_id_fkey";
            columns: ["project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
        ];
      };
      organization_memberships: {
        Row: {
          active: boolean;
          created_at: string;
          invited_by: string | null;
          is_test: boolean;
          organization_id: string;
          requested_role: Database["public"]["Enums"]["app_role"] | null;
          role: Database["public"]["Enums"]["app_role"];
          status: string;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          active?: boolean;
          created_at?: string;
          invited_by?: string | null;
          is_test?: boolean;
          organization_id: string;
          requested_role?: Database["public"]["Enums"]["app_role"] | null;
          role: Database["public"]["Enums"]["app_role"];
          status?: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          active?: boolean;
          created_at?: string;
          invited_by?: string | null;
          is_test?: boolean;
          organization_id?: string;
          requested_role?: Database["public"]["Enums"]["app_role"] | null;
          role?: Database["public"]["Enums"]["app_role"];
          status?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "organization_memberships_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      organization_permission_grants: {
        Row: {
          created_at: string;
          granted_by: string;
          id: string;
          organization_id: string;
          permission: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          granted_by: string;
          id?: string;
          organization_id: string;
          permission: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          granted_by?: string;
          id?: string;
          organization_id?: string;
          permission?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "permission_grants_org_fk";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      organizations: {
        Row: {
          created_at: string;
          id: string;
          name: string;
          slug: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          name: string;
          slug: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          name?: string;
          slug?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      person_logistics_defaults: {
        Row: {
          accessibility_notes: string;
          booking_name: string;
          contact_id: string;
          dietary_notes: string;
          home_airport: string;
          hotel_preferences: string;
          organization_id: string;
          rider_file_id: string | null;
          transportation_preferences: string;
          updated_at: string;
          updated_by: string | null;
          version: number;
        };
        ComputedFields: never;
        Insert: {
          accessibility_notes?: string;
          booking_name?: string;
          contact_id: string;
          dietary_notes?: string;
          home_airport?: string;
          hotel_preferences?: string;
          organization_id: string;
          rider_file_id?: string | null;
          transportation_preferences?: string;
          updated_at?: string;
          updated_by?: string | null;
          version?: number;
        };
        Update: {
          accessibility_notes?: string;
          booking_name?: string;
          contact_id?: string;
          dietary_notes?: string;
          home_airport?: string;
          hotel_preferences?: string;
          organization_id?: string;
          rider_file_id?: string | null;
          transportation_preferences?: string;
          updated_at?: string;
          updated_by?: string | null;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "person_logistics_contact_fk";
            columns: ["contact_id"];
            isOneToOne: true;
            referencedRelation: "crew_contacts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "person_logistics_org_fk";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "person_logistics_rider_fk";
            columns: ["rider_file_id"];
            isOneToOne: false;
            referencedRelation: "project_files";
            referencedColumns: ["id"];
          },
        ];
      };
      profile_contacts: {
        Row: {
          email: string | null;
          hide_email: boolean;
          hide_phone: boolean;
          phone: string | null;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          email?: string | null;
          hide_email?: boolean;
          hide_phone?: boolean;
          phone?: string | null;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          email?: string | null;
          hide_email?: boolean;
          hide_phone?: boolean;
          phone?: string | null;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "profile_contacts_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: true;
            referencedRelation: "profiles";
            referencedColumns: ["user_id"];
          },
        ];
      };
      profiles: {
        Row: {
          avatar_url: string | null;
          created_at: string;
          display_name: string;
          phone_e164: string | null;
          phone_verified_at: string | null;
          sms_opt_in_at: string | null;
          sms_opt_out_at: string | null;
          title: string | null;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          avatar_url?: string | null;
          created_at?: string;
          display_name: string;
          phone_e164?: string | null;
          phone_verified_at?: string | null;
          sms_opt_in_at?: string | null;
          sms_opt_out_at?: string | null;
          title?: string | null;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          avatar_url?: string | null;
          created_at?: string;
          display_name?: string;
          phone_e164?: string | null;
          phone_verified_at?: string | null;
          sms_opt_in_at?: string | null;
          sms_opt_out_at?: string | null;
          title?: string | null;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      project_contacts: {
        Row: {
          created_at: string;
          deleted_at: string | null;
          email: string | null;
          essential_offline: boolean;
          id: string;
          name: string;
          phone: string | null;
          project_id: string;
          role: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          deleted_at?: string | null;
          email?: string | null;
          essential_offline?: boolean;
          id?: string;
          name: string;
          phone?: string | null;
          project_id: string;
          role?: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          deleted_at?: string | null;
          email?: string | null;
          essential_offline?: boolean;
          id?: string;
          name?: string;
          phone?: string | null;
          project_id?: string;
          role?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "project_contacts_project_id_fkey";
            columns: ["project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
        ];
      };
      project_file_access_grants: {
        Row: {
          file_id: string;
          granted_at: string;
          granted_by_user_id: string;
          id: string;
          organization_id: string;
          revoked_at: string | null;
          subject_audience: string | null;
          subject_department: string | null;
          subject_key: string | null;
          subject_kind: string;
          subject_person_id: string | null;
          updated_at: string;
          version: number;
        };
        ComputedFields: never;
        Insert: {
          file_id: string;
          granted_at?: string;
          granted_by_user_id: string;
          id?: string;
          organization_id: string;
          revoked_at?: string | null;
          subject_audience?: string | null;
          subject_department?: string | null;
          subject_key?: never;
          subject_kind: string;
          subject_person_id?: string | null;
          updated_at?: string;
          version?: number;
        };
        Update: {
          file_id?: string;
          granted_at?: string;
          granted_by_user_id?: string;
          id?: string;
          organization_id?: string;
          revoked_at?: string | null;
          subject_audience?: string | null;
          subject_department?: string | null;
          subject_key?: never;
          subject_kind?: string;
          subject_person_id?: string | null;
          updated_at?: string;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "project_file_access_grants_file_id_fkey";
            columns: ["file_id"];
            isOneToOne: false;
            referencedRelation: "project_files";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "project_file_access_grants_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      project_file_access_requests: {
        Row: {
          decided_at: string | null;
          decided_by_user_id: string | null;
          file_id: string;
          id: string;
          organization_id: string;
          reason: string;
          requested_at: string;
          requester_person_id: string;
          status: string;
          updated_at: string;
          version: number;
        };
        ComputedFields: never;
        Insert: {
          decided_at?: string | null;
          decided_by_user_id?: string | null;
          file_id: string;
          id?: string;
          organization_id: string;
          reason?: string;
          requested_at?: string;
          requester_person_id: string;
          status?: string;
          updated_at?: string;
          version?: number;
        };
        Update: {
          decided_at?: string | null;
          decided_by_user_id?: string | null;
          file_id?: string;
          id?: string;
          organization_id?: string;
          reason?: string;
          requested_at?: string;
          requester_person_id?: string;
          status?: string;
          updated_at?: string;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "project_file_access_requests_file_id_fkey";
            columns: ["file_id"];
            isOneToOne: false;
            referencedRelation: "project_files";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "project_file_access_requests_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      project_files: {
        Row: {
          archived_at: string | null;
          audience: string;
          category: string;
          checksum_sha256: string;
          classification: string;
          confidential: boolean;
          created_at: string;
          description: string;
          display_name: string;
          event_id: string | null;
          id: string;
          mime: string;
          organization_id: string;
          original_filename: string;
          replaced_by: string | null;
          size_bytes: number;
          source_message_attachment_id: string | null;
          status: string;
          storage_path: string;
          updated_at: string;
          uploaded_by: string;
          version: number;
          view_only: boolean;
          visibility: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          audience: string;
          category: string;
          checksum_sha256: string;
          classification: string;
          confidential?: boolean;
          created_at?: string;
          description?: string;
          display_name: string;
          event_id?: string | null;
          id?: string;
          mime: string;
          organization_id: string;
          original_filename: string;
          replaced_by?: string | null;
          size_bytes: number;
          source_message_attachment_id?: string | null;
          status?: string;
          storage_path: string;
          updated_at?: string;
          uploaded_by: string;
          version?: number;
          view_only?: boolean;
          visibility?: string;
        };
        Update: {
          archived_at?: string | null;
          audience?: string;
          category?: string;
          checksum_sha256?: string;
          classification?: string;
          confidential?: boolean;
          created_at?: string;
          description?: string;
          display_name?: string;
          event_id?: string | null;
          id?: string;
          mime?: string;
          organization_id?: string;
          original_filename?: string;
          replaced_by?: string | null;
          size_bytes?: number;
          source_message_attachment_id?: string | null;
          status?: string;
          storage_path?: string;
          updated_at?: string;
          uploaded_by?: string;
          version?: number;
          view_only?: boolean;
          visibility?: string;
        };
        Relationships: [
          {
            foreignKeyName: "project_files_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "event_workspaces";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "project_files_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "project_files_replaced_by_fkey";
            columns: ["replaced_by"];
            isOneToOne: false;
            referencedRelation: "project_files";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "project_files_source_message_attachment_id_fkey";
            columns: ["source_message_attachment_id"];
            isOneToOne: true;
            referencedRelation: "message_attachments";
            referencedColumns: ["id"];
          },
        ];
      };
      project_members: {
        Row: {
          created_at: string;
          project_id: string;
          removed_at: string | null;
          talent_subject: boolean;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          project_id: string;
          removed_at?: string | null;
          talent_subject?: boolean;
          user_id: string;
        };
        Update: {
          created_at?: string;
          project_id?: string;
          removed_at?: string | null;
          talent_subject?: boolean;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "project_members_project_id_fkey";
            columns: ["project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
        ];
      };
      projects: {
        Row: {
          archived_at: string | null;
          city: string;
          client: string;
          codename: string;
          created_at: string;
          created_by: string;
          currency: string;
          deleted_at: string | null;
          event_date: string | null;
          id: string;
          name: string;
          organization_id: string;
          project_type: string;
          stage: Database["public"]["Enums"]["project_stage"];
          timezone: string;
          updated_at: string;
          venue: string;
          version: number;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          city?: string;
          client?: string;
          codename: string;
          created_at?: string;
          created_by: string;
          currency?: string;
          deleted_at?: string | null;
          event_date?: string | null;
          id?: string;
          name: string;
          organization_id: string;
          project_type?: string;
          stage?: Database["public"]["Enums"]["project_stage"];
          timezone?: string;
          updated_at?: string;
          venue?: string;
          version?: number;
        };
        Update: {
          archived_at?: string | null;
          city?: string;
          client?: string;
          codename?: string;
          created_at?: string;
          created_by?: string;
          currency?: string;
          deleted_at?: string | null;
          event_date?: string | null;
          id?: string;
          name?: string;
          organization_id?: string;
          project_type?: string;
          stage?: Database["public"]["Enums"]["project_stage"];
          timezone?: string;
          updated_at?: string;
          venue?: string;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "projects_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      push_subscriptions: {
        Row: {
          auth: string;
          created_at: string;
          endpoint: string;
          expiration_time: number | null;
          id: string;
          p256dh: string;
          status: string;
          updated_at: string;
          user_agent: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          auth: string;
          created_at?: string;
          endpoint: string;
          expiration_time?: number | null;
          id?: string;
          p256dh: string;
          status?: string;
          updated_at?: string;
          user_agent?: string;
          user_id: string;
        };
        Update: {
          auth?: string;
          created_at?: string;
          endpoint?: string;
          expiration_time?: number | null;
          id?: string;
          p256dh?: string;
          status?: string;
          updated_at?: string;
          user_agent?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      schedule_items: {
        Row: {
          assignee_user_id: string | null;
          created_at: string;
          created_by: string;
          deleted_at: string | null;
          details: string;
          id: string;
          project_id: string;
          sort_order: number;
          starts_at: string | null;
          status: string;
          title: string;
          updated_at: string;
          version: number;
        };
        ComputedFields: never;
        Insert: {
          assignee_user_id?: string | null;
          created_at?: string;
          created_by: string;
          deleted_at?: string | null;
          details?: string;
          id?: string;
          project_id: string;
          sort_order?: number;
          starts_at?: string | null;
          status?: string;
          title: string;
          updated_at?: string;
          version?: number;
        };
        Update: {
          assignee_user_id?: string | null;
          created_at?: string;
          created_by?: string;
          deleted_at?: string | null;
          details?: string;
          id?: string;
          project_id?: string;
          sort_order?: number;
          starts_at?: string | null;
          status?: string;
          title?: string;
          updated_at?: string;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "schedule_items_project_id_fkey";
            columns: ["project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
        ];
      };
      talent_group_members: {
        Row: {
          added_at: string;
          contact_id: string;
          group_id: string;
          organization_id: string;
        };
        ComputedFields: never;
        Insert: {
          added_at?: string;
          contact_id: string;
          group_id: string;
          organization_id: string;
        };
        Update: {
          added_at?: string;
          contact_id?: string;
          group_id?: string;
          organization_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "talent_group_members_contact_id_fkey";
            columns: ["contact_id"];
            isOneToOne: false;
            referencedRelation: "crew_contacts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "talent_group_members_group_id_fkey";
            columns: ["group_id"];
            isOneToOne: false;
            referencedRelation: "talent_groups";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "talent_group_members_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      talent_groups: {
        Row: {
          active: boolean;
          created_at: string;
          created_by: string | null;
          id: string;
          kind: string;
          name: string;
          notes: string;
          organization_id: string;
          seed_key: string | null;
          sort_order: number;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          active?: boolean;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          kind?: string;
          name: string;
          notes?: string;
          organization_id: string;
          seed_key?: string | null;
          sort_order?: number;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          active?: boolean;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          kind?: string;
          name?: string;
          notes?: string;
          organization_id?: string;
          seed_key?: string | null;
          sort_order?: number;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "talent_groups_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      task_comments: {
        Row: {
          author_user_id: string;
          body: string;
          created_at: string;
          id: string;
          schedule_item_id: string;
        };
        ComputedFields: never;
        Insert: {
          author_user_id: string;
          body: string;
          created_at?: string;
          id?: string;
          schedule_item_id: string;
        };
        Update: {
          author_user_id?: string;
          body?: string;
          created_at?: string;
          id?: string;
          schedule_item_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "task_comments_schedule_item_id_fkey";
            columns: ["schedule_item_id"];
            isOneToOne: false;
            referencedRelation: "schedule_items";
            referencedColumns: ["id"];
          },
        ];
      };
      ticketing_alerts: {
        Row: {
          created_at: string;
          event_id: string | null;
          id: string;
          kind: string;
          message: string;
          organization_id: string;
          resolved_at: string | null;
          resolved_by: string | null;
          severity: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          event_id?: string | null;
          id?: string;
          kind: string;
          message: string;
          organization_id: string;
          resolved_at?: string | null;
          resolved_by?: string | null;
          severity?: string;
        };
        Update: {
          created_at?: string;
          event_id?: string | null;
          id?: string;
          kind?: string;
          message?: string;
          organization_id?: string;
          resolved_at?: string | null;
          resolved_by?: string | null;
          severity?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ticketing_alerts_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_event_catalog";
            referencedColumns: ["event_id"];
          },
          {
            foreignKeyName: "ticketing_alerts_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_event_summary";
            referencedColumns: ["event_id"];
          },
          {
            foreignKeyName: "ticketing_alerts_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_events";
            referencedColumns: ["event_id"];
          },
          {
            foreignKeyName: "ticketing_alerts_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      ticketing_audit_events: {
        Row: {
          action: string;
          actor_user_id: string | null;
          created_at: string;
          event_id: string | null;
          id: string;
          metadata: NonNullable<Json>;
          organization_id: string;
          request_ref: string | null;
          subject_ref: string;
          subject_table: string;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          actor_user_id?: string | null;
          created_at?: string;
          event_id?: string | null;
          id?: string;
          metadata?: NonNullable<Json>;
          organization_id: string;
          request_ref?: string | null;
          subject_ref: string;
          subject_table: string;
        };
        Update: {
          action?: string;
          actor_user_id?: string | null;
          created_at?: string;
          event_id?: string | null;
          id?: string;
          metadata?: NonNullable<Json>;
          organization_id?: string;
          request_ref?: string | null;
          subject_ref?: string;
          subject_table?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ticketing_audit_events_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_event_catalog";
            referencedColumns: ["event_id"];
          },
          {
            foreignKeyName: "ticketing_audit_events_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_event_summary";
            referencedColumns: ["event_id"];
          },
          {
            foreignKeyName: "ticketing_audit_events_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_events";
            referencedColumns: ["event_id"];
          },
          {
            foreignKeyName: "ticketing_audit_events_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      ticketing_consents: {
        Row: {
          channel: string;
          evidence: NonNullable<Json>;
          fan_id: string;
          id: string;
          occurred_at: string;
          organization_id: string;
          policy_version: string;
          purpose: string;
          source: string;
          state: string;
        };
        ComputedFields: never;
        Insert: {
          channel: string;
          evidence?: NonNullable<Json>;
          fan_id: string;
          id?: string;
          occurred_at?: string;
          organization_id: string;
          policy_version: string;
          purpose: string;
          source: string;
          state: string;
        };
        Update: {
          channel?: string;
          evidence?: NonNullable<Json>;
          fan_id?: string;
          id?: string;
          occurred_at?: string;
          organization_id?: string;
          policy_version?: string;
          purpose?: string;
          source?: string;
          state?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ticketing_consents_fan_id_fkey";
            columns: ["fan_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_fans";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ticketing_consents_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      ticketing_credential_keys: {
        Row: {
          algorithm: string;
          created_at: string;
          id: string;
          public_jwk: NonNullable<Json>;
          status: string;
          valid_from: string;
          valid_until: string | null;
        };
        ComputedFields: never;
        Insert: {
          algorithm?: string;
          created_at?: string;
          id: string;
          public_jwk: NonNullable<Json>;
          status?: string;
          valid_from?: string;
          valid_until?: string | null;
        };
        Update: {
          algorithm?: string;
          created_at?: string;
          id?: string;
          public_jwk?: NonNullable<Json>;
          status?: string;
          valid_from?: string;
          valid_until?: string | null;
        };
        Relationships: [];
      };
      ticketing_entitlements: {
        Row: {
          code: string;
          entitlement_kind: string;
          event_id: string;
          id: string;
          metadata: NonNullable<Json>;
          name: string;
          organization_id: string;
        };
        ComputedFields: never;
        Insert: {
          code: string;
          entitlement_kind: string;
          event_id: string;
          id?: string;
          metadata?: NonNullable<Json>;
          name: string;
          organization_id: string;
        };
        Update: {
          code?: string;
          entitlement_kind?: string;
          event_id?: string;
          id?: string;
          metadata?: NonNullable<Json>;
          name?: string;
          organization_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ticketing_entitlements_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_event_catalog";
            referencedColumns: ["event_id"];
          },
          {
            foreignKeyName: "ticketing_entitlements_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_event_summary";
            referencedColumns: ["event_id"];
          },
          {
            foreignKeyName: "ticketing_entitlements_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_events";
            referencedColumns: ["event_id"];
          },
          {
            foreignKeyName: "ticketing_entitlements_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      ticketing_event_assignments: {
        Row: {
          assigned_by: string;
          assignment_role: string;
          created_at: string;
          event_id: string;
          organization_id: string;
          user_id: string;
          valid_from: string | null;
          valid_until: string | null;
        };
        ComputedFields: never;
        Insert: {
          assigned_by: string;
          assignment_role?: string;
          created_at?: string;
          event_id: string;
          organization_id: string;
          user_id: string;
          valid_from?: string | null;
          valid_until?: string | null;
        };
        Update: {
          assigned_by?: string;
          assignment_role?: string;
          created_at?: string;
          event_id?: string;
          organization_id?: string;
          user_id?: string;
          valid_from?: string | null;
          valid_until?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "ticketing_event_assignments_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_event_catalog";
            referencedColumns: ["event_id"];
          },
          {
            foreignKeyName: "ticketing_event_assignments_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_event_summary";
            referencedColumns: ["event_id"];
          },
          {
            foreignKeyName: "ticketing_event_assignments_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_events";
            referencedColumns: ["event_id"];
          },
          {
            foreignKeyName: "ticketing_event_assignments_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      ticketing_event_policies: {
        Row: {
          created_at: string;
          created_by: string;
          event_id: string;
          id: string;
          organization_id: string;
          policy: NonNullable<Json>;
          published_at: string | null;
          state: string;
          version: number;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by: string;
          event_id: string;
          id?: string;
          organization_id: string;
          policy?: NonNullable<Json>;
          published_at?: string | null;
          state?: string;
          version: number;
        };
        Update: {
          created_at?: string;
          created_by?: string;
          event_id?: string;
          id?: string;
          organization_id?: string;
          policy?: NonNullable<Json>;
          published_at?: string | null;
          state?: string;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "ticketing_event_policies_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_event_catalog";
            referencedColumns: ["event_id"];
          },
          {
            foreignKeyName: "ticketing_event_policies_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_event_summary";
            referencedColumns: ["event_id"];
          },
          {
            foreignKeyName: "ticketing_event_policies_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_events";
            referencedColumns: ["event_id"];
          },
          {
            foreignKeyName: "ticketing_event_policies_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      ticketing_events: {
        Row: {
          artwork_url: string | null;
          change_review_required: boolean;
          created_at: string;
          current_policy_version: number;
          event_id: string;
          organization_id: string;
          policies_configured: boolean;
          provider_ready: boolean;
          public_description: string;
          public_slug: string | null;
          publication_status: string;
          sales_end_at: string | null;
          sales_start_at: string | null;
          updated_at: string;
          version: number;
        };
        ComputedFields: never;
        Insert: {
          artwork_url?: string | null;
          change_review_required?: boolean;
          created_at?: string;
          current_policy_version?: number;
          event_id: string;
          organization_id: string;
          policies_configured?: boolean;
          provider_ready?: boolean;
          public_description?: string;
          public_slug?: string | null;
          publication_status?: string;
          sales_end_at?: string | null;
          sales_start_at?: string | null;
          updated_at?: string;
          version?: number;
        };
        Update: {
          artwork_url?: string | null;
          change_review_required?: boolean;
          created_at?: string;
          current_policy_version?: number;
          event_id?: string;
          organization_id?: string;
          policies_configured?: boolean;
          provider_ready?: boolean;
          public_description?: string;
          public_slug?: string | null;
          publication_status?: string;
          sales_end_at?: string | null;
          sales_start_at?: string | null;
          updated_at?: string;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "ticketing_events_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: true;
            referencedRelation: "event_workspaces";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ticketing_events_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      ticketing_fan_accounts: {
        Row: {
          auth_user_id: string;
          fan_id: string;
          linked_at: string;
          organization_id: string;
        };
        ComputedFields: never;
        Insert: {
          auth_user_id: string;
          fan_id: string;
          linked_at?: string;
          organization_id: string;
        };
        Update: {
          auth_user_id?: string;
          fan_id?: string;
          linked_at?: string;
          organization_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ticketing_fan_accounts_fan_id_fkey";
            columns: ["fan_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_fans";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ticketing_fan_accounts_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      ticketing_fan_identifiers: {
        Row: {
          created_at: string;
          fan_id: string;
          id: string;
          kind: string;
          normalized_value: string;
          organization_id: string;
          verified_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          fan_id: string;
          id?: string;
          kind: string;
          normalized_value: string;
          organization_id: string;
          verified_at?: string | null;
        };
        Update: {
          created_at?: string;
          fan_id?: string;
          id?: string;
          kind?: string;
          normalized_value?: string;
          organization_id?: string;
          verified_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "ticketing_fan_identifiers_fan_id_fkey";
            columns: ["fan_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_fans";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ticketing_fan_identifiers_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      ticketing_fans: {
        Row: {
          city: string;
          created_at: string;
          display_name: string;
          id: string;
          lifecycle_stage: string;
          organization_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          city?: string;
          created_at?: string;
          display_name?: string;
          id?: string;
          lifecycle_stage?: string;
          organization_id: string;
          updated_at?: string;
        };
        Update: {
          city?: string;
          created_at?: string;
          display_name?: string;
          id?: string;
          lifecycle_stage?: string;
          organization_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ticketing_fans_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      ticketing_hold_items: {
        Row: {
          admissions: number;
          hold_id: string;
          id: string;
          inventory_pool_id: string | null;
          line_total_minor: number;
          product_id: string;
          quantity: number;
          unit_price_minor: number;
        };
        ComputedFields: never;
        Insert: {
          admissions: number;
          hold_id: string;
          id?: string;
          inventory_pool_id?: string | null;
          line_total_minor: number;
          product_id: string;
          quantity: number;
          unit_price_minor: number;
        };
        Update: {
          admissions?: number;
          hold_id?: string;
          id?: string;
          inventory_pool_id?: string | null;
          line_total_minor?: number;
          product_id?: string;
          quantity?: number;
          unit_price_minor?: number;
        };
        Relationships: [
          {
            foreignKeyName: "ticketing_hold_items_hold_id_fkey";
            columns: ["hold_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_inventory_holds";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ticketing_hold_items_inventory_pool_id_fkey";
            columns: ["inventory_pool_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_inventory_pools";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ticketing_hold_items_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_products";
            referencedColumns: ["id"];
          },
        ];
      };
      ticketing_inventory_holds: {
        Row: {
          access_code_id: string | null;
          created_at: string;
          currency: string;
          discount_minor: number;
          event_id: string;
          expires_at: string;
          fan_id: string | null;
          fee_minor: number;
          id: string;
          idempotency_key: string;
          organization_id: string;
          promo_code_id: string | null;
          status: string;
          subtotal_minor: number;
          tax_minor: number;
          total_minor: number;
        };
        ComputedFields: never;
        Insert: {
          access_code_id?: string | null;
          created_at?: string;
          currency?: string;
          discount_minor?: number;
          event_id: string;
          expires_at: string;
          fan_id?: string | null;
          fee_minor?: number;
          id?: string;
          idempotency_key: string;
          organization_id: string;
          promo_code_id?: string | null;
          status?: string;
          subtotal_minor?: number;
          tax_minor?: number;
          total_minor?: number;
        };
        Update: {
          access_code_id?: string | null;
          created_at?: string;
          currency?: string;
          discount_minor?: number;
          event_id?: string;
          expires_at?: string;
          fan_id?: string | null;
          fee_minor?: number;
          id?: string;
          idempotency_key?: string;
          organization_id?: string;
          promo_code_id?: string | null;
          status?: string;
          subtotal_minor?: number;
          tax_minor?: number;
          total_minor?: number;
        };
        Relationships: [
          {
            foreignKeyName: "ticketing_inventory_holds_access_code_id_fkey";
            columns: ["access_code_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_promo_codes";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ticketing_inventory_holds_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_event_catalog";
            referencedColumns: ["event_id"];
          },
          {
            foreignKeyName: "ticketing_inventory_holds_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_event_summary";
            referencedColumns: ["event_id"];
          },
          {
            foreignKeyName: "ticketing_inventory_holds_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_events";
            referencedColumns: ["event_id"];
          },
          {
            foreignKeyName: "ticketing_inventory_holds_fan_id_fkey";
            columns: ["fan_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_fans";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ticketing_inventory_holds_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ticketing_inventory_holds_promo_code_id_fkey";
            columns: ["promo_code_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_promo_codes";
            referencedColumns: ["id"];
          },
        ];
      };
      ticketing_inventory_pools: {
        Row: {
          capacity: number;
          created_at: string;
          event_id: string;
          held: number;
          id: string;
          name: string;
          organization_id: string;
          reserved: number;
          sold: number;
          updated_at: string;
          version: number;
        };
        ComputedFields: never;
        Insert: {
          capacity: number;
          created_at?: string;
          event_id: string;
          held?: number;
          id?: string;
          name: string;
          organization_id: string;
          reserved?: number;
          sold?: number;
          updated_at?: string;
          version?: number;
        };
        Update: {
          capacity?: number;
          created_at?: string;
          event_id?: string;
          held?: number;
          id?: string;
          name?: string;
          organization_id?: string;
          reserved?: number;
          sold?: number;
          updated_at?: string;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "ticketing_inventory_pools_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_event_catalog";
            referencedColumns: ["event_id"];
          },
          {
            foreignKeyName: "ticketing_inventory_pools_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_event_summary";
            referencedColumns: ["event_id"];
          },
          {
            foreignKeyName: "ticketing_inventory_pools_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_events";
            referencedColumns: ["event_id"];
          },
          {
            foreignKeyName: "ticketing_inventory_pools_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      ticketing_inventory_releases: {
        Row: {
          allocation_limit: number | null;
          created_at: string;
          ends_at: string | null;
          event_id: string;
          id: string;
          inventory_pool_id: string;
          name: string;
          organization_id: string;
          product_id: string;
          sequence: number;
          starts_at: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          allocation_limit?: number | null;
          created_at?: string;
          ends_at?: string | null;
          event_id: string;
          id?: string;
          inventory_pool_id: string;
          name: string;
          organization_id: string;
          product_id: string;
          sequence?: number;
          starts_at?: string | null;
          updated_at?: string;
        };
        Update: {
          allocation_limit?: number | null;
          created_at?: string;
          ends_at?: string | null;
          event_id?: string;
          id?: string;
          inventory_pool_id?: string;
          name?: string;
          organization_id?: string;
          product_id?: string;
          sequence?: number;
          starts_at?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ticketing_inventory_releases_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_event_catalog";
            referencedColumns: ["event_id"];
          },
          {
            foreignKeyName: "ticketing_inventory_releases_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_event_summary";
            referencedColumns: ["event_id"];
          },
          {
            foreignKeyName: "ticketing_inventory_releases_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_events";
            referencedColumns: ["event_id"];
          },
          {
            foreignKeyName: "ticketing_inventory_releases_inventory_pool_id_fkey";
            columns: ["inventory_pool_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_inventory_pools";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ticketing_inventory_releases_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ticketing_inventory_releases_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: true;
            referencedRelation: "ticketing_products";
            referencedColumns: ["id"];
          },
        ];
      };
      ticketing_manifests: {
        Row: {
          created_at: string;
          device_id: string;
          event_id: string;
          expires_at: string;
          id: string;
          payload_hash: string;
          revoked_at: string | null;
          version: number;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          device_id: string;
          event_id: string;
          expires_at: string;
          id?: string;
          payload_hash: string;
          revoked_at?: string | null;
          version: number;
        };
        Update: {
          created_at?: string;
          device_id?: string;
          event_id?: string;
          expires_at?: string;
          id?: string;
          payload_hash?: string;
          revoked_at?: string | null;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "ticketing_manifests_device_id_fkey";
            columns: ["device_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_scanner_devices";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ticketing_manifests_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_event_catalog";
            referencedColumns: ["event_id"];
          },
          {
            foreignKeyName: "ticketing_manifests_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_event_summary";
            referencedColumns: ["event_id"];
          },
          {
            foreignKeyName: "ticketing_manifests_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_events";
            referencedColumns: ["event_id"];
          },
        ];
      };
      ticketing_order_items: {
        Row: {
          admissions: number;
          id: string;
          line_total_minor: number;
          order_id: string;
          product_id: string | null;
          product_snapshot: NonNullable<Json>;
          quantity: number;
          unit_price_minor: number;
        };
        ComputedFields: never;
        Insert: {
          admissions: number;
          id?: string;
          line_total_minor: number;
          order_id: string;
          product_id?: string | null;
          product_snapshot: NonNullable<Json>;
          quantity: number;
          unit_price_minor: number;
        };
        Update: {
          admissions?: number;
          id?: string;
          line_total_minor?: number;
          order_id?: string;
          product_id?: string | null;
          product_snapshot?: NonNullable<Json>;
          quantity?: number;
          unit_price_minor?: number;
        };
        Relationships: [
          {
            foreignKeyName: "ticketing_order_items_order_id_fkey";
            columns: ["order_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ticketing_order_items_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_products";
            referencedColumns: ["id"];
          },
        ];
      };
      ticketing_order_requests: {
        Row: {
          created_at: string;
          event_id: string;
          id: string;
          idempotency_key: string;
          order_id: string;
          organization_id: string;
          reason: string;
          request_kind: string;
          requested_by: string;
          resolution_note: string | null;
          resolved_at: string | null;
          resolved_by: string | null;
          status: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          event_id: string;
          id?: string;
          idempotency_key: string;
          order_id: string;
          organization_id: string;
          reason: string;
          request_kind?: string;
          requested_by: string;
          resolution_note?: string | null;
          resolved_at?: string | null;
          resolved_by?: string | null;
          status?: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          event_id?: string;
          id?: string;
          idempotency_key?: string;
          order_id?: string;
          organization_id?: string;
          reason?: string;
          request_kind?: string;
          requested_by?: string;
          resolution_note?: string | null;
          resolved_at?: string | null;
          resolved_by?: string | null;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ticketing_order_requests_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_event_catalog";
            referencedColumns: ["event_id"];
          },
          {
            foreignKeyName: "ticketing_order_requests_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_event_summary";
            referencedColumns: ["event_id"];
          },
          {
            foreignKeyName: "ticketing_order_requests_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_events";
            referencedColumns: ["event_id"];
          },
          {
            foreignKeyName: "ticketing_order_requests_order_id_fkey";
            columns: ["order_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ticketing_order_requests_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      ticketing_orders: {
        Row: {
          auth_user_id: string | null;
          channel: string;
          confirmed_at: string | null;
          created_at: string;
          currency: string;
          discount_minor: number;
          event_id: string;
          fan_id: string | null;
          fee_minor: number;
          hold_id: string | null;
          id: string;
          idempotency_key: string;
          organization_id: string;
          payment_status: string;
          policy_snapshot: NonNullable<Json>;
          purchaser_snapshot: NonNullable<Json>;
          refunded_minor: number;
          retrieval_token_expires_at: string;
          retrieval_token_hash: string | null;
          status: string;
          subtotal_minor: number;
          tax_minor: number;
          total_minor: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          auth_user_id?: string | null;
          channel: string;
          confirmed_at?: string | null;
          created_at?: string;
          currency: string;
          discount_minor?: number;
          event_id: string;
          fan_id?: string | null;
          fee_minor?: number;
          hold_id?: string | null;
          id?: string;
          idempotency_key: string;
          organization_id: string;
          payment_status: string;
          policy_snapshot: NonNullable<Json>;
          purchaser_snapshot: NonNullable<Json>;
          refunded_minor?: number;
          retrieval_token_expires_at?: string;
          retrieval_token_hash?: string | null;
          status: string;
          subtotal_minor: number;
          tax_minor?: number;
          total_minor: number;
          updated_at?: string;
        };
        Update: {
          auth_user_id?: string | null;
          channel?: string;
          confirmed_at?: string | null;
          created_at?: string;
          currency?: string;
          discount_minor?: number;
          event_id?: string;
          fan_id?: string | null;
          fee_minor?: number;
          hold_id?: string | null;
          id?: string;
          idempotency_key?: string;
          organization_id?: string;
          payment_status?: string;
          policy_snapshot?: NonNullable<Json>;
          purchaser_snapshot?: NonNullable<Json>;
          refunded_minor?: number;
          retrieval_token_expires_at?: string;
          retrieval_token_hash?: string | null;
          status?: string;
          subtotal_minor?: number;
          tax_minor?: number;
          total_minor?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ticketing_orders_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_event_catalog";
            referencedColumns: ["event_id"];
          },
          {
            foreignKeyName: "ticketing_orders_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_event_summary";
            referencedColumns: ["event_id"];
          },
          {
            foreignKeyName: "ticketing_orders_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_events";
            referencedColumns: ["event_id"];
          },
          {
            foreignKeyName: "ticketing_orders_fan_id_fkey";
            columns: ["fan_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_fans";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ticketing_orders_hold_id_fkey";
            columns: ["hold_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_inventory_holds";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ticketing_orders_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      ticketing_outbox_jobs: {
        Row: {
          attempts: number;
          available_at: string;
          created_at: string;
          event_id: string | null;
          id: string;
          job_kind: string;
          last_error: string | null;
          locked_at: string | null;
          order_id: string | null;
          organization_id: string;
          payload: NonNullable<Json>;
          status: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          attempts?: number;
          available_at?: string;
          created_at?: string;
          event_id?: string | null;
          id?: string;
          job_kind: string;
          last_error?: string | null;
          locked_at?: string | null;
          order_id?: string | null;
          organization_id: string;
          payload?: NonNullable<Json>;
          status?: string;
          updated_at?: string;
        };
        Update: {
          attempts?: number;
          available_at?: string;
          created_at?: string;
          event_id?: string | null;
          id?: string;
          job_kind?: string;
          last_error?: string | null;
          locked_at?: string | null;
          order_id?: string | null;
          organization_id?: string;
          payload?: NonNullable<Json>;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ticketing_outbox_jobs_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_event_catalog";
            referencedColumns: ["event_id"];
          },
          {
            foreignKeyName: "ticketing_outbox_jobs_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_event_summary";
            referencedColumns: ["event_id"];
          },
          {
            foreignKeyName: "ticketing_outbox_jobs_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_events";
            referencedColumns: ["event_id"];
          },
          {
            foreignKeyName: "ticketing_outbox_jobs_order_id_fkey";
            columns: ["order_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ticketing_outbox_jobs_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      ticketing_payments: {
        Row: {
          amount_minor: number;
          created_at: string;
          currency: string;
          id: string;
          idempotency_key: string;
          order_id: string;
          provider: string;
          provider_reference: string;
          status: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          amount_minor: number;
          created_at?: string;
          currency: string;
          id?: string;
          idempotency_key: string;
          order_id: string;
          provider: string;
          provider_reference: string;
          status: string;
          updated_at?: string;
        };
        Update: {
          amount_minor?: number;
          created_at?: string;
          currency?: string;
          id?: string;
          idempotency_key?: string;
          order_id?: string;
          provider?: string;
          provider_reference?: string;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ticketing_payments_order_id_fkey";
            columns: ["order_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_orders";
            referencedColumns: ["id"];
          },
        ];
      };
      ticketing_product_entitlements: {
        Row: {
          entitlement_id: string;
          product_id: string;
          quantity: number;
        };
        ComputedFields: never;
        Insert: {
          entitlement_id: string;
          product_id: string;
          quantity?: number;
        };
        Update: {
          entitlement_id?: string;
          product_id?: string;
          quantity?: number;
        };
        Relationships: [
          {
            foreignKeyName: "ticketing_product_entitlements_entitlement_id_fkey";
            columns: ["entitlement_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_entitlements";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ticketing_product_entitlements_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_products";
            referencedColumns: ["id"];
          },
        ];
      };
      ticketing_products: {
        Row: {
          accessibility: boolean;
          admission_count: number;
          created_at: string;
          currency: string;
          description: string;
          event_id: string;
          id: string;
          inventory_pool_id: string | null;
          metadata: NonNullable<Json>;
          name: string;
          organization_id: string;
          price_minor: number;
          product_kind: string;
          purchase_limit: number;
          sale_end_at: string | null;
          sale_start_at: string | null;
          status: string;
          updated_at: string;
          version: number;
          visibility: string;
          zone: string;
        };
        ComputedFields: never;
        Insert: {
          accessibility?: boolean;
          admission_count?: number;
          created_at?: string;
          currency?: string;
          description?: string;
          event_id: string;
          id?: string;
          inventory_pool_id?: string | null;
          metadata?: NonNullable<Json>;
          name: string;
          organization_id: string;
          price_minor?: number;
          product_kind: string;
          purchase_limit?: number;
          sale_end_at?: string | null;
          sale_start_at?: string | null;
          status?: string;
          updated_at?: string;
          version?: number;
          visibility?: string;
          zone?: string;
        };
        Update: {
          accessibility?: boolean;
          admission_count?: number;
          created_at?: string;
          currency?: string;
          description?: string;
          event_id?: string;
          id?: string;
          inventory_pool_id?: string | null;
          metadata?: NonNullable<Json>;
          name?: string;
          organization_id?: string;
          price_minor?: number;
          product_kind?: string;
          purchase_limit?: number;
          sale_end_at?: string | null;
          sale_start_at?: string | null;
          status?: string;
          updated_at?: string;
          version?: number;
          visibility?: string;
          zone?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ticketing_products_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_event_catalog";
            referencedColumns: ["event_id"];
          },
          {
            foreignKeyName: "ticketing_products_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_event_summary";
            referencedColumns: ["event_id"];
          },
          {
            foreignKeyName: "ticketing_products_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_events";
            referencedColumns: ["event_id"];
          },
          {
            foreignKeyName: "ticketing_products_inventory_pool_id_fkey";
            columns: ["inventory_pool_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_inventory_pools";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ticketing_products_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      ticketing_promo_codes: {
        Row: {
          active: boolean;
          code: string;
          code_kind: string;
          discount_kind: string | null;
          discount_value: number | null;
          event_id: string;
          id: string;
          maximum_redemptions: number | null;
          organization_id: string;
          redemptions: number;
          reserved_redemptions: number;
          valid_from: string | null;
          valid_until: string | null;
        };
        ComputedFields: never;
        Insert: {
          active?: boolean;
          code: string;
          code_kind?: string;
          discount_kind?: string | null;
          discount_value?: number | null;
          event_id: string;
          id?: string;
          maximum_redemptions?: number | null;
          organization_id: string;
          redemptions?: number;
          reserved_redemptions?: number;
          valid_from?: string | null;
          valid_until?: string | null;
        };
        Update: {
          active?: boolean;
          code?: string;
          code_kind?: string;
          discount_kind?: string | null;
          discount_value?: number | null;
          event_id?: string;
          id?: string;
          maximum_redemptions?: number | null;
          organization_id?: string;
          redemptions?: number;
          reserved_redemptions?: number;
          valid_from?: string | null;
          valid_until?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "ticketing_promo_codes_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_event_catalog";
            referencedColumns: ["event_id"];
          },
          {
            foreignKeyName: "ticketing_promo_codes_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_event_summary";
            referencedColumns: ["event_id"];
          },
          {
            foreignKeyName: "ticketing_promo_codes_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_events";
            referencedColumns: ["event_id"];
          },
          {
            foreignKeyName: "ticketing_promo_codes_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      ticketing_rate_limit_buckets: {
        Row: {
          request_count: number;
          scope_hash: string;
          updated_at: string;
          window_started_at: string;
        };
        ComputedFields: never;
        Insert: {
          request_count?: number;
          scope_hash: string;
          updated_at?: string;
          window_started_at: string;
        };
        Update: {
          request_count?: number;
          scope_hash?: string;
          updated_at?: string;
          window_started_at?: string;
        };
        Relationships: [];
      };
      ticketing_reconciliation_batches: {
        Row: {
          accepted_count: number;
          client_batch_ref: string;
          conflict_count: number;
          created_at: string;
          created_by: string;
          device_id: string;
          event_id: string;
          id: string;
          manifest_version: number;
        };
        ComputedFields: never;
        Insert: {
          accepted_count?: number;
          client_batch_ref: string;
          conflict_count?: number;
          created_at?: string;
          created_by: string;
          device_id: string;
          event_id: string;
          id?: string;
          manifest_version: number;
        };
        Update: {
          accepted_count?: number;
          client_batch_ref?: string;
          conflict_count?: number;
          created_at?: string;
          created_by?: string;
          device_id?: string;
          event_id?: string;
          id?: string;
          manifest_version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "ticketing_reconciliation_batches_device_id_fkey";
            columns: ["device_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_scanner_devices";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ticketing_reconciliation_batches_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_event_catalog";
            referencedColumns: ["event_id"];
          },
          {
            foreignKeyName: "ticketing_reconciliation_batches_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_event_summary";
            referencedColumns: ["event_id"];
          },
          {
            foreignKeyName: "ticketing_reconciliation_batches_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_events";
            referencedColumns: ["event_id"];
          },
        ];
      };
      ticketing_refunds: {
        Row: {
          amount_minor: number;
          created_at: string;
          id: string;
          idempotency_key: string;
          order_id: string;
          payment_id: string | null;
          processed_by: string | null;
          provider_reference: string | null;
          reason: string;
          requested_by: string;
          status: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          amount_minor: number;
          created_at?: string;
          id?: string;
          idempotency_key: string;
          order_id: string;
          payment_id?: string | null;
          processed_by?: string | null;
          provider_reference?: string | null;
          reason: string;
          requested_by: string;
          status?: string;
          updated_at?: string;
        };
        Update: {
          amount_minor?: number;
          created_at?: string;
          id?: string;
          idempotency_key?: string;
          order_id?: string;
          payment_id?: string | null;
          processed_by?: string | null;
          provider_reference?: string | null;
          reason?: string;
          requested_by?: string;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ticketing_refunds_order_id_fkey";
            columns: ["order_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ticketing_refunds_payment_id_fkey";
            columns: ["payment_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_payments";
            referencedColumns: ["id"];
          },
        ];
      };
      ticketing_reserved_units: {
        Row: {
          event_id: string;
          hold_id: string | null;
          id: string;
          inventory_pool_id: string;
          label: string;
          metadata: NonNullable<Json>;
          order_id: string | null;
          party_size: number;
          product_id: string | null;
          status: string;
        };
        ComputedFields: never;
        Insert: {
          event_id: string;
          hold_id?: string | null;
          id?: string;
          inventory_pool_id: string;
          label: string;
          metadata?: NonNullable<Json>;
          order_id?: string | null;
          party_size: number;
          product_id?: string | null;
          status?: string;
        };
        Update: {
          event_id?: string;
          hold_id?: string | null;
          id?: string;
          inventory_pool_id?: string;
          label?: string;
          metadata?: NonNullable<Json>;
          order_id?: string | null;
          party_size?: number;
          product_id?: string | null;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ticketing_reserved_units_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_event_catalog";
            referencedColumns: ["event_id"];
          },
          {
            foreignKeyName: "ticketing_reserved_units_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_event_summary";
            referencedColumns: ["event_id"];
          },
          {
            foreignKeyName: "ticketing_reserved_units_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_events";
            referencedColumns: ["event_id"];
          },
          {
            foreignKeyName: "ticketing_reserved_units_hold_id_fkey";
            columns: ["hold_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_inventory_holds";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ticketing_reserved_units_inventory_pool_id_fkey";
            columns: ["inventory_pool_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_inventory_pools";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ticketing_reserved_units_order_id_fkey";
            columns: ["order_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ticketing_reserved_units_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_products";
            referencedColumns: ["id"];
          },
        ];
      };
      ticketing_scan_events: {
        Row: {
          action: string;
          actor_user_id: string;
          client_event_ref: string;
          device_id: string;
          event_id: string;
          id: string;
          metadata: NonNullable<Json>;
          occurred_at: string;
          offline: boolean;
          received_at: string;
          result: string;
          ticket_id: string;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          actor_user_id: string;
          client_event_ref: string;
          device_id: string;
          event_id: string;
          id?: string;
          metadata?: NonNullable<Json>;
          occurred_at: string;
          offline?: boolean;
          received_at?: string;
          result: string;
          ticket_id: string;
        };
        Update: {
          action?: string;
          actor_user_id?: string;
          client_event_ref?: string;
          device_id?: string;
          event_id?: string;
          id?: string;
          metadata?: NonNullable<Json>;
          occurred_at?: string;
          offline?: boolean;
          received_at?: string;
          result?: string;
          ticket_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ticketing_scan_events_device_id_fkey";
            columns: ["device_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_scanner_devices";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ticketing_scan_events_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_event_catalog";
            referencedColumns: ["event_id"];
          },
          {
            foreignKeyName: "ticketing_scan_events_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_event_summary";
            referencedColumns: ["event_id"];
          },
          {
            foreignKeyName: "ticketing_scan_events_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_events";
            referencedColumns: ["event_id"];
          },
          {
            foreignKeyName: "ticketing_scan_events_ticket_id_fkey";
            columns: ["ticket_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_tickets";
            referencedColumns: ["id"];
          },
        ];
      };
      ticketing_scanner_devices: {
        Row: {
          created_at: string;
          id: string;
          last_seen_at: string | null;
          name: string;
          organization_id: string;
          public_key_jwk: NonNullable<Json>;
          revoked_at: string | null;
          revoked_by: string | null;
          status: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          last_seen_at?: string | null;
          name: string;
          organization_id: string;
          public_key_jwk: NonNullable<Json>;
          revoked_at?: string | null;
          revoked_by?: string | null;
          status?: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          last_seen_at?: string | null;
          name?: string;
          organization_id?: string;
          public_key_jwk?: NonNullable<Json>;
          revoked_at?: string | null;
          revoked_by?: string | null;
          status?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ticketing_scanner_devices_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      ticketing_settings: {
        Row: {
          created_at: string;
          door_enabled: boolean;
          organization_id: string;
          payment_provider: string;
          public_sales_enabled: boolean;
          ticketing_enabled: boolean;
          transactional_email_ready: boolean;
          updated_at: string;
          updated_by: string | null;
          version: number;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          door_enabled?: boolean;
          organization_id: string;
          payment_provider?: string;
          public_sales_enabled?: boolean;
          ticketing_enabled?: boolean;
          transactional_email_ready?: boolean;
          updated_at?: string;
          updated_by?: string | null;
          version?: number;
        };
        Update: {
          created_at?: string;
          door_enabled?: boolean;
          organization_id?: string;
          payment_provider?: string;
          public_sales_enabled?: boolean;
          ticketing_enabled?: boolean;
          transactional_email_ready?: boolean;
          updated_at?: string;
          updated_by?: string | null;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "ticketing_settings_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: true;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      ticketing_staff_capabilities: {
        Row: {
          capability: string;
          created_at: string;
          granted_by: string;
          organization_id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          capability: string;
          created_at?: string;
          granted_by: string;
          organization_id: string;
          user_id: string;
        };
        Update: {
          capability?: string;
          created_at?: string;
          granted_by?: string;
          organization_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ticketing_staff_capabilities_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      ticketing_ticket_entitlements: {
        Row: {
          entitlement_id: string;
          redeemed_at: string | null;
          status: string;
          ticket_id: string;
        };
        ComputedFields: never;
        Insert: {
          entitlement_id: string;
          redeemed_at?: string | null;
          status?: string;
          ticket_id: string;
        };
        Update: {
          entitlement_id?: string;
          redeemed_at?: string | null;
          status?: string;
          ticket_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ticketing_ticket_entitlements_entitlement_id_fkey";
            columns: ["entitlement_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_entitlements";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ticketing_ticket_entitlements_ticket_id_fkey";
            columns: ["ticket_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_tickets";
            referencedColumns: ["id"];
          },
        ];
      };
      ticketing_tickets: {
        Row: {
          admission_number: number;
          attendee_name: string;
          credential_nonce_hash: string | null;
          credential_payload: string | null;
          credential_version: number;
          event_id: string;
          fan_id: string | null;
          id: string;
          issued_at: string;
          order_id: string;
          order_item_id: string;
          revoked_at: string | null;
          status: string;
        };
        ComputedFields: never;
        Insert: {
          admission_number: number;
          attendee_name?: string;
          credential_nonce_hash?: string | null;
          credential_payload?: string | null;
          credential_version?: number;
          event_id: string;
          fan_id?: string | null;
          id?: string;
          issued_at?: string;
          order_id: string;
          order_item_id: string;
          revoked_at?: string | null;
          status?: string;
        };
        Update: {
          admission_number?: number;
          attendee_name?: string;
          credential_nonce_hash?: string | null;
          credential_payload?: string | null;
          credential_version?: number;
          event_id?: string;
          fan_id?: string | null;
          id?: string;
          issued_at?: string;
          order_id?: string;
          order_item_id?: string;
          revoked_at?: string | null;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ticketing_tickets_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_event_catalog";
            referencedColumns: ["event_id"];
          },
          {
            foreignKeyName: "ticketing_tickets_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_event_summary";
            referencedColumns: ["event_id"];
          },
          {
            foreignKeyName: "ticketing_tickets_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_events";
            referencedColumns: ["event_id"];
          },
          {
            foreignKeyName: "ticketing_tickets_fan_id_fkey";
            columns: ["fan_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_fans";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ticketing_tickets_order_id_fkey";
            columns: ["order_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ticketing_tickets_order_item_id_fkey";
            columns: ["order_item_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_order_items";
            referencedColumns: ["id"];
          },
        ];
      };
      ticketing_vip_inquiries: {
        Row: {
          contact: NonNullable<Json>;
          created_at: string;
          event_id: string;
          fan_id: string | null;
          guests: number;
          id: string;
          notes: string;
          organization_id: string;
          status: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          contact: NonNullable<Json>;
          created_at?: string;
          event_id: string;
          fan_id?: string | null;
          guests: number;
          id?: string;
          notes?: string;
          organization_id: string;
          status?: string;
          updated_at?: string;
        };
        Update: {
          contact?: NonNullable<Json>;
          created_at?: string;
          event_id?: string;
          fan_id?: string | null;
          guests?: number;
          id?: string;
          notes?: string;
          organization_id?: string;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ticketing_vip_inquiries_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_event_catalog";
            referencedColumns: ["event_id"];
          },
          {
            foreignKeyName: "ticketing_vip_inquiries_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_event_summary";
            referencedColumns: ["event_id"];
          },
          {
            foreignKeyName: "ticketing_vip_inquiries_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_events";
            referencedColumns: ["event_id"];
          },
          {
            foreignKeyName: "ticketing_vip_inquiries_fan_id_fkey";
            columns: ["fan_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_fans";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ticketing_vip_inquiries_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      ticketing_webhook_receipts: {
        Row: {
          attempts: number;
          error_message: string | null;
          event_id: string | null;
          id: string;
          organization_id: string | null;
          processed_at: string | null;
          provider: string;
          provider_event_ref: string;
          received_at: string;
          signature_valid: boolean;
          status: string;
        };
        ComputedFields: never;
        Insert: {
          attempts?: number;
          error_message?: string | null;
          event_id?: string | null;
          id?: string;
          organization_id?: string | null;
          processed_at?: string | null;
          provider: string;
          provider_event_ref: string;
          received_at?: string;
          signature_valid: boolean;
          status?: string;
        };
        Update: {
          attempts?: number;
          error_message?: string | null;
          event_id?: string | null;
          id?: string;
          organization_id?: string | null;
          processed_at?: string | null;
          provider?: string;
          provider_event_ref?: string;
          received_at?: string;
          signature_valid?: boolean;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ticketing_webhook_receipts_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_event_catalog";
            referencedColumns: ["event_id"];
          },
          {
            foreignKeyName: "ticketing_webhook_receipts_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_event_summary";
            referencedColumns: ["event_id"];
          },
          {
            foreignKeyName: "ticketing_webhook_receipts_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "ticketing_events";
            referencedColumns: ["event_id"];
          },
          {
            foreignKeyName: "ticketing_webhook_receipts_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      travel_items: {
        Row: {
          approved_at: string | null;
          approved_by: string | null;
          assigned_contact_id: string | null;
          assigned_user_id: string | null;
          cost: number;
          created_at: string;
          deleted_at: string | null;
          detail: string;
          id: string;
          kind: string;
          label: string;
          project_id: string;
          status: Database["public"]["Enums"]["travel_status"];
          updated_at: string;
          version: number;
        };
        ComputedFields: never;
        Insert: {
          approved_at?: string | null;
          approved_by?: string | null;
          assigned_contact_id?: string | null;
          assigned_user_id?: string | null;
          cost?: number;
          created_at?: string;
          deleted_at?: string | null;
          detail?: string;
          id?: string;
          kind: string;
          label: string;
          project_id: string;
          status?: Database["public"]["Enums"]["travel_status"];
          updated_at?: string;
          version?: number;
        };
        Update: {
          approved_at?: string | null;
          approved_by?: string | null;
          assigned_contact_id?: string | null;
          assigned_user_id?: string | null;
          cost?: number;
          created_at?: string;
          deleted_at?: string | null;
          detail?: string;
          id?: string;
          kind?: string;
          label?: string;
          project_id?: string;
          status?: Database["public"]["Enums"]["travel_status"];
          updated_at?: string;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "travel_items_assigned_contact_id_fkey";
            columns: ["assigned_contact_id"];
            isOneToOne: false;
            referencedRelation: "project_contacts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "travel_items_project_id_fkey";
            columns: ["project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
        ];
      };
      venues: {
        Row: {
          address: string;
          capacity: number | null;
          city: string;
          country: string;
          created_at: string;
          created_by: string | null;
          id: string;
          latitude: number | null;
          longitude: number | null;
          name: string;
          notes: string;
          organization_id: string;
          region: string;
          seed_key: string | null;
          updated_at: string;
          updated_by: string | null;
          website: string;
        };
        ComputedFields: never;
        Insert: {
          address?: string;
          capacity?: number | null;
          city: string;
          country?: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          latitude?: number | null;
          longitude?: number | null;
          name: string;
          notes?: string;
          organization_id: string;
          region?: string;
          seed_key?: string | null;
          updated_at?: string;
          updated_by?: string | null;
          website?: string;
        };
        Update: {
          address?: string;
          capacity?: number | null;
          city?: string;
          country?: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          latitude?: number | null;
          longitude?: number | null;
          name?: string;
          notes?: string;
          organization_id?: string;
          region?: string;
          seed_key?: string | null;
          updated_at?: string;
          updated_by?: string | null;
          website?: string;
        };
        Relationships: [
          {
            foreignKeyName: "venues_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: {
      ticketing_event_catalog: {
        Row: {
          artwork_url: string | null;
          change_review_required: boolean | null;
          city: string | null;
          current_policy_version: number | null;
          doors_time: string | null;
          event_date: string | null;
          event_id: string | null;
          event_type: string | null;
          name: string | null;
          organization_id: string | null;
          policies_configured: boolean | null;
          provider_ready: boolean | null;
          public_description: string | null;
          public_slug: string | null;
          publication_status: string | null;
          sales_end_at: string | null;
          sales_start_at: string | null;
          show_time: string | null;
          timezone: string | null;
          venue: string | null;
          version: number | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "ticketing_events_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: true;
            referencedRelation: "event_workspaces";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ticketing_events_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      ticketing_event_summary: {
        Row: {
          capacity: number | null;
          checked_in: number | null;
          event_id: string | null;
          gross_minor: number | null;
          held: number | null;
          organization_id: string | null;
          public_slug: string | null;
          publication_status: string | null;
          refunded_minor: number | null;
          sold: number | null;
          unresolved_alerts: number | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "ticketing_events_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: true;
            referencedRelation: "event_workspaces";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ticketing_events_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Functions: {
      accept_team_invitation: {
        Args: Record<PropertyKey, never>;
        Returns: string;
      };
      account_contact_details: {
        Args: { p_user_ids: string[] };
        Returns: {
          email: string;
          hide_email: boolean;
          hide_phone: boolean;
          phone: string;
          user_id: string;
        }[];
      };
      archive_expense_report: {
        Args: {
          p_archive: boolean;
          p_expected_version: number;
          p_report: string;
        };
        Returns: {
          approved_at: string | null;
          approved_by: string | null;
          archived_at: string | null;
          archived_by: string | null;
          created_at: string;
          created_by: string;
          currency: string;
          event_id: string | null;
          ever_submitted: boolean;
          id: string;
          organization_id: string;
          paid_at: string | null;
          paid_by: string | null;
          payee_contact_id: string | null;
          payment_reference: string;
          purpose: string;
          report_kind: string;
          status: string;
          submitted_at: string | null;
          title: string;
          total_minor: number;
          updated_at: string;
          vendor_name: string;
          version: number;
        };
        SetofOptions: {
          from: "*";
          to: "expense_reports";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      archive_logistics_attachment: {
        Args: { p_attachment: string; p_expected_version: number };
        Returns: boolean;
      };
      as_uuid: { Args: { p: string }; Returns: string };
      assign_event_task: {
        Args: {
          p_assignee_person_ids: string[];
          p_event_id: string;
          p_expected_version: number;
          p_task_id: string;
        };
        Returns: Json;
      };
      assign_event_task_unchecked: {
        Args: {
          p_assignee_person_ids: string[];
          p_event_id: string;
          p_expected_version: number;
          p_task_id: string;
        };
        Returns: Json;
      };
      attach_expense_file: {
        Args: {
          p_expected_version: number;
          p_file: string;
          p_item: string;
          p_label: string;
          p_report: string;
          p_type: string;
        };
        Returns: string;
      };
      attach_logistics_file: {
        Args: {
          p_contact: string;
          p_event: string;
          p_expected_version: number;
          p_file: string;
          p_label: string;
          p_travel: string;
          p_type: string;
        };
        Returns: string;
      };
      attach_message_files: {
        Args: { p_attachment_ids: string[]; p_message_id: string };
        Returns: undefined;
      };
      backfill_fourth_rope_event: {
        Args: { p_event_id: string };
        Returns: undefined;
      };
      bootstrap_organization: { Args: { org_name?: string }; Returns: string };
      can_access_channel: {
        Args: { target_channel_id: string };
        Returns: boolean;
      };
      can_access_expense_file: {
        Args: { p_file: string; p_user?: string };
        Returns: boolean;
      };
      can_access_logistics_file: {
        Args: { p_file: string; p_user?: string };
        Returns: boolean;
      };
      can_access_project: {
        Args: { target_project_id: string };
        Returns: boolean;
      };
      can_manage_extraction_run: {
        Args: { target_event_id: string };
        Returns: boolean;
      };
      can_manage_project: {
        Args: { target_project_id: string };
        Returns: boolean;
      };
      can_open_project_file: {
        Args: { target_file_id: string };
        Returns: boolean;
      };
      can_read_event_logistics: {
        Args: { p_contact?: string; p_event: string; p_user?: string };
        Returns: boolean;
      };
      can_see_private_contact: {
        Args: { p_organization_id: string; p_user_id: string };
        Returns: boolean;
      };
      can_use_event_notes: {
        Args: { target_event_id: string; target_org: string };
        Returns: boolean;
      };
      clear_test_data: { Args: Record<PropertyKey, never>; Returns: undefined };
      create_department_channel: {
        Args: {
          p_department: string;
          p_event_id: string;
          p_member_ids?: string[];
          p_name: string;
        };
        Returns: string;
      };
      create_event_task: {
        Args: { p_event_id: string; p_expected_version: number; p_task: Json };
        Returns: Json;
      };
      create_event_with_channel: {
        Args: { p_data: Json; p_event_id: string };
        Returns: Json;
      };
      create_expense_report: {
        Args: {
          p_currency: string;
          p_event: string;
          p_payee: string;
          p_purpose: string;
          p_title: string;
        };
        Returns: string;
      };
      create_expense_report_v2: { Args: { p_values: Json }; Returns: string };
      create_team_channel: {
        Args: {
          p_event_id?: string;
          p_kind: string;
          p_member_ids?: string[];
          p_name: string;
        };
        Returns: string;
      };
      crew_contact_details: {
        Args: { p_organization_id: string };
        Returns: {
          contact_id: string;
          email: string;
          hide_email: boolean;
          hide_phone: boolean;
          phone: string;
        }[];
      };
      current_org_role: {
        Args: { target_organization_id: string };
        Returns: Database["public"]["Enums"]["app_role"];
      };
      delete_expense_item: {
        Args: { p_expected_version: number; p_item: string; p_report: string };
        Returns: {
          approved_at: string | null;
          approved_by: string | null;
          archived_at: string | null;
          archived_by: string | null;
          created_at: string;
          created_by: string;
          currency: string;
          event_id: string | null;
          ever_submitted: boolean;
          id: string;
          organization_id: string;
          paid_at: string | null;
          paid_by: string | null;
          payee_contact_id: string | null;
          payment_reference: string;
          purpose: string;
          report_kind: string;
          status: string;
          submitted_at: string | null;
          title: string;
          total_minor: number;
          updated_at: string;
          vendor_name: string;
          version: number;
        };
        SetofOptions: {
          from: "*";
          to: "expense_reports";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      delete_expense_report: {
        Args: { p_expected_version: number; p_report: string };
        Returns: boolean;
      };
      delete_message: { Args: { p_message_id: string }; Returns: undefined };
      ensure_person_contact: {
        Args: { p_organization_id: string; p_user_id: string };
        Returns: string;
      };
      event_data_with_update: {
        Args: {
          actor_id: string;
          actor_name: string;
          event_data: Json;
          update_kind: string;
          update_message: string;
        };
        Returns: Json;
      };
      event_normalize: {
        Args: { p_data: Json; p_event_id: string; p_org: string };
        Returns: Json;
      };
      event_project: { Args: { p_event_id: string }; Returns: undefined };
      event_projection: { Args: { p_event_id: string }; Returns: Json };
      event_sync_children: {
        Args: { p_data: Json; p_event_id: string; p_org: string };
        Returns: undefined;
      };
      event_view_for: {
        Args: { person: string; src: Json; tier: string };
        Returns: Json;
      };
      general_workspace_staff: { Args: { target_org: string }; Returns: Json };
      get_app_schema_version: {
        Args: Record<PropertyKey, never>;
        Returns: number;
      };
      get_ticketing_schema_version: {
        Args: Record<PropertyKey, never>;
        Returns: number;
      };
      has_active_file_grant: {
        Args: { target_file_id: string };
        Returns: boolean;
      };
      has_org_permission: {
        Args: { p_org: string; p_permission: string; p_user?: string };
        Returns: boolean;
      };
      has_person_file_grant: {
        Args: { target_file_id: string };
        Returns: boolean;
      };
      hide_direct_conversation: {
        Args: { p_channel_id: string };
        Returns: undefined;
      };
      is_contact_self: {
        Args: { p_contact: string; p_user?: string };
        Returns: boolean;
      };
      is_event_participant: {
        Args: { target_event_id: string };
        Returns: boolean;
      };
      is_executive_contact: {
        Args: { p_category: string; p_extra_roles: Json };
        Returns: boolean;
      };
      is_expense_manager: {
        Args: { p_org: string; p_user?: string };
        Returns: boolean;
      };
      is_expense_owner: {
        Args: { p_org: string; p_user?: string };
        Returns: boolean;
      };
      is_org_manager: {
        Args: { target_organization_id: string };
        Returns: boolean;
      };
      is_org_member: {
        Args: { target_organization_id: string };
        Returns: boolean;
      };
      is_org_owner: {
        Args: { target_organization_id: string };
        Returns: boolean;
      };
      json_array: { Args: { p: Json }; Returns: Json };
      json_bool: {
        Args: { p: Json; p_default: boolean; p_key: string };
        Returns: boolean;
      };
      json_int: { Args: { p: Json; p_key: string }; Returns: number };
      json_text: {
        Args: { p: Json; p_default?: string; p_key: string };
        Returns: string;
      };
      list_channel_inbox: {
        Args: Record<PropertyKey, never>;
        Returns: {
          created_at: string;
          event_id: string;
          id: string;
          kind: string;
          last_message_at: string;
          last_message_author_id: string;
          last_message_body: string;
          last_message_id: string;
          member_ids: string[];
          my_last_read_at: string;
          name: string;
          unread_count: number;
        }[];
      };
      manage_member: {
        Args: {
          action: string;
          new_role?: Database["public"]["Enums"]["app_role"];
          target_user: string;
        };
        Returns: undefined;
      };
      open_direct_channel: { Args: { other_user: string }; Returns: string };
      open_group_direct_channel: {
        Args: { person_ids: string[] };
        Returns: string;
      };
      person_in_department: {
        Args: { target_department: string; target_event_id: string };
        Returns: boolean;
      };
      person_ref_for: { Args: { p_name: string }; Returns: string };
      record_expense_export: {
        Args: { p_event?: string; p_report?: string };
        Returns: string;
      };
      refresh_event_shares: {
        Args: { target_event_id: string };
        Returns: undefined;
      };
      replace_expense_attachment: {
        Args: {
          p_attachment: string;
          p_expected_version: number;
          p_file: string;
        };
        Returns: {
          archived_at: string | null;
          archived_by: string | null;
          attachment_type: string;
          created_at: string;
          file_id: string;
          id: string;
          item_id: string | null;
          label: string;
          organization_id: string;
          report_id: string;
          updated_at: string;
          uploaded_by: string;
        };
        SetofOptions: {
          from: "*";
          to: "expense_attachments";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      replace_logistics_attachment: {
        Args: {
          p_attachment: string;
          p_expected_version: number;
          p_file: string;
        };
        Returns: {
          archived_at: string | null;
          archived_by: string | null;
          attachment_type: string;
          contact_id: string | null;
          created_at: string;
          event_id: string;
          file_id: string;
          id: string;
          label: string;
          organization_id: string;
          travel_id: string | null;
          updated_at: string;
          uploaded_by: string;
        };
        SetofOptions: {
          from: "*";
          to: "event_logistics_attachments";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      save_event_person_logistics: {
        Args: {
          p_contact: string;
          p_event: string;
          p_expected_version: number;
          p_values: Json;
        };
        Returns: {
          accessibility_notes: string;
          booking_name: string;
          booking_references: string;
          confirmation_status: string;
          contact_id: string;
          credentials: string;
          curfew: string;
          departure: string;
          dietary_notes: string;
          driver: string;
          event_id: string;
          flights: string;
          green_room: string;
          guest_list_notes: string;
          home_airport: string;
          hotel_check_in: string;
          hotel_check_out: string;
          hotel_name: string;
          id: string;
          internal_follow_up: string;
          liaison_user_id: string | null;
          local_transport: string;
          meals: string;
          media_call: string;
          organization_id: string;
          parking: string;
          pickup: string;
          rail: string;
          rehearsal: string;
          response_deadline: string;
          rider_notes: string;
          rooming: string;
          soundcheck: string;
          stage_call: string;
          updated_at: string;
          updated_by: string | null;
          version: number;
          walkthrough: string;
        };
        SetofOptions: {
          from: "*";
          to: "event_person_logistics";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      save_expense_item: {
        Args: {
          p_expected_version: number;
          p_item: string;
          p_report: string;
          p_values: Json;
        };
        Returns: string;
      };
      save_expense_report: {
        Args: { p_expected_version: number; p_report: string; p_values: Json };
        Returns: {
          approved_at: string | null;
          approved_by: string | null;
          archived_at: string | null;
          archived_by: string | null;
          created_at: string;
          created_by: string;
          currency: string;
          event_id: string | null;
          ever_submitted: boolean;
          id: string;
          organization_id: string;
          paid_at: string | null;
          paid_by: string | null;
          payee_contact_id: string | null;
          payment_reference: string;
          purpose: string;
          report_kind: string;
          status: string;
          submitted_at: string | null;
          title: string;
          total_minor: number;
          updated_at: string;
          vendor_name: string;
          version: number;
        };
        SetofOptions: {
          from: "*";
          to: "expense_reports";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      save_my_contact: {
        Args: { p_hide_email: boolean; p_hide_phone: boolean; p_phone: string };
        Returns: undefined;
      };
      save_person_logistics: {
        Args: { p_contact: string; p_expected_version: number; p_values: Json };
        Returns: {
          accessibility_notes: string;
          booking_name: string;
          contact_id: string;
          dietary_notes: string;
          home_airport: string;
          hotel_preferences: string;
          organization_id: string;
          rider_file_id: string | null;
          transportation_preferences: string;
          updated_at: string;
          updated_by: string | null;
          version: number;
        };
        SetofOptions: {
          from: "*";
          to: "person_logistics_defaults";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      schedule_time_label: { Args: { value: string }; Returns: string };
      seed_readiness_templates: {
        Args: { target_org: string };
        Returns: undefined;
      };
      send_message: {
        Args: {
          p_body: string;
          p_channel_id: string;
          p_client_mutation_id: string;
          p_mentioned_user_ids?: string[];
          p_reply_to_message_id?: string;
        };
        Returns: string;
      };
      set_champion: {
        Args: {
          p_championship: string;
          p_contact?: string;
          p_event?: string;
          p_group?: string;
          p_won_at?: string;
        };
        Returns: undefined;
      };
      set_my_task_status: {
        Args: { p_event_id: string; p_status: string; p_task_id: string };
        Returns: number;
      };
      set_org_permission: {
        Args: { p_enabled: boolean; p_permission: string; p_user: string };
        Returns: undefined;
      };
      storage_project_id: { Args: { object_name: string }; Returns: string };
      sync_general_workspace: {
        Args: { target_org: string };
        Returns: undefined;
      };
      task_assignee_ids: { Args: { task: Json }; Returns: string[] };
      ticketing_accept_scan: {
        Args: {
          p_actor: string;
          p_client_event_ref: string;
          p_device: string;
          p_event: string;
          p_occurred_at: string;
          p_offline?: boolean;
          p_ticket: string;
        };
        Returns: Json;
      };
      ticketing_can_scan_event: { Args: { p_event: string }; Returns: boolean };
      ticketing_claim_order: { Args: { p_token: string }; Returns: Json };
      ticketing_claim_outbox: {
        Args: { p_limit?: number };
        Returns: {
          attempts: number;
          available_at: string;
          created_at: string;
          event_id: string | null;
          id: string;
          job_kind: string;
          last_error: string | null;
          locked_at: string | null;
          order_id: string | null;
          organization_id: string;
          payload: NonNullable<Json>;
          status: string;
          updated_at: string;
        }[];
        SetofOptions: {
          from: "*";
          to: "ticketing_outbox_jobs";
          isOneToOne: false;
          isSetofReturn: true;
        };
      };
      ticketing_consume_rate_limit: {
        Args: {
          p_max_requests: number;
          p_scope_hash: string;
          p_window_seconds: number;
        };
        Returns: boolean;
      };
      ticketing_expire_holds: {
        Args: Record<PropertyKey, never>;
        Returns: number;
      };
      ticketing_finalize_free_order: {
        Args: {
          p_auth_user_id?: string;
          p_customer: Json;
          p_hold: string;
          p_idempotency_key: string;
        };
        Returns: Json;
      };
      ticketing_has_capability: {
        Args: { p_capability: string; p_org: string };
        Returns: boolean;
      };
      ticketing_issue_staff_order: {
        Args: {
          p_customer: Json;
          p_event: string;
          p_idempotency_key: string;
          p_is_comp: boolean;
          p_product: string;
          p_quantity: number;
          p_unit_price_minor: number;
        };
        Returns: Json;
      };
      ticketing_operational_status: {
        Args: { p_event?: string };
        Returns: {
          event_id: string;
          expiring_holds: number;
          failed_outbox: number;
          inventory_violations: number;
          pending_outbox: number;
          provider_mismatches: number;
          scan_conflicts: number;
          unresolved_alerts: number;
          webhook_failures: number;
        }[];
      };
      ticketing_public_catalog: {
        Args: { p_slug?: string };
        Returns: {
          artwork_url: string;
          city: string;
          description: string;
          doors_time: string;
          event_date: string;
          event_id: string;
          event_type: string;
          name: string;
          products: Json;
          public_slug: string;
          sales_end_at: string;
          sales_start_at: string;
          show_time: string;
          timezone: string;
          venue: string;
        }[];
      };
      ticketing_public_catalog_with_access: {
        Args: { p_access_code: string; p_slug: string };
        Returns: {
          artwork_url: string;
          city: string;
          description: string;
          doors_time: string;
          event_date: string;
          event_id: string;
          event_type: string;
          name: string;
          products: Json;
          public_slug: string;
          sales_end_at: string;
          sales_start_at: string;
          show_time: string;
          timezone: string;
          venue: string;
        }[];
      };
      ticketing_publish_event: {
        Args: { p_event: string };
        Returns: {
          artwork_url: string | null;
          change_review_required: boolean;
          created_at: string;
          current_policy_version: number;
          event_id: string;
          organization_id: string;
          policies_configured: boolean;
          provider_ready: boolean;
          public_description: string;
          public_slug: string | null;
          publication_status: string;
          sales_end_at: string | null;
          sales_start_at: string | null;
          updated_at: string;
          version: number;
        };
        SetofOptions: {
          from: "*";
          to: "ticketing_events";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      ticketing_refresh_operational_alerts: {
        Args: Record<PropertyKey, never>;
        Returns: number;
      };
      ticketing_release_hold: {
        Args: { p_hold: string; p_reason?: string };
        Returns: boolean;
      };
      ticketing_request_cancellation: {
        Args: { p_idempotency_key: string; p_order: string; p_reason: string };
        Returns: Json;
      };
      ticketing_request_refund: {
        Args: {
          p_amount_minor: number;
          p_idempotency_key: string;
          p_order: string;
          p_reason: string;
        };
        Returns: Json;
      };
      ticketing_reserve_inventory: {
        Args: {
          p_access_code?: string;
          p_auth_user_id?: string;
          p_event_id: string;
          p_hold_minutes?: number;
          p_idempotency_key: string;
          p_items: Json;
          p_promo_code?: string;
        };
        Returns: Json;
      };
      ticketing_resolve_cancellation: {
        Args: { p_approve: boolean; p_note?: string; p_request: string };
        Returns: Json;
      };
      ticketing_retrieve_order: { Args: { p_token: string }; Returns: Json };
      ticketing_reverse_scan: {
        Args: {
          p_actor: string;
          p_client_event_ref: string;
          p_device: string;
          p_occurred_at: string;
          p_ticket: string;
        };
        Returns: Json;
      };
      ticketing_run_maintenance: {
        Args: Record<PropertyKey, never>;
        Returns: Json;
      };
      ticketing_save_event_setup: {
        Args: {
          p_codes?: Json;
          p_config: Json;
          p_event: string;
          p_expected_version: number;
          p_policy: Json;
          p_products: Json;
          p_publish?: boolean;
        };
        Returns: Json;
      };
      ticketing_set_scanner_assignment: {
        Args: {
          p_active: boolean;
          p_event: string;
          p_user: string;
          p_valid_from?: string;
          p_valid_until?: string;
        };
        Returns: Json;
      };
      transition_expense_report: {
        Args: {
          p_expected_version: number;
          p_note?: string;
          p_report: string;
          p_to: string;
        };
        Returns: {
          approved_at: string | null;
          approved_by: string | null;
          archived_at: string | null;
          archived_by: string | null;
          created_at: string;
          created_by: string;
          currency: string;
          event_id: string | null;
          ever_submitted: boolean;
          id: string;
          organization_id: string;
          paid_at: string | null;
          paid_by: string | null;
          payee_contact_id: string | null;
          payment_reference: string;
          purpose: string;
          report_kind: string;
          status: string;
          submitted_at: string | null;
          title: string;
          total_minor: number;
          updated_at: string;
          vendor_name: string;
          version: number;
        };
        SetofOptions: {
          from: "*";
          to: "expense_reports";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      update_assigned_task_status: {
        Args: {
          expected_version: number;
          next_status: string;
          target_task_id: string;
        };
        Returns: {
          assignee_user_id: string | null;
          created_at: string;
          created_by: string;
          deleted_at: string | null;
          details: string;
          id: string;
          project_id: string;
          sort_order: number;
          starts_at: string | null;
          status: string;
          title: string;
          updated_at: string;
          version: number;
        };
        SetofOptions: {
          from: "*";
          to: "schedule_items";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      update_event_operations: {
        Args: {
          p_event_id: string;
          p_expected_version: number;
          p_schedule: Json;
        };
        Returns: number;
      };
      update_expense_attachment: {
        Args: {
          p_archive?: boolean;
          p_attachment: string;
          p_expected_version: number;
          p_label: string;
          p_type: string;
        };
        Returns: {
          archived_at: string | null;
          archived_by: string | null;
          attachment_type: string;
          created_at: string;
          file_id: string;
          id: string;
          item_id: string | null;
          label: string;
          organization_id: string;
          report_id: string;
          updated_at: string;
          uploaded_by: string;
        };
        SetofOptions: {
          from: "*";
          to: "expense_attachments";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      update_my_access_request: {
        Args: { requested: Database["public"]["Enums"]["app_role"] };
        Returns: undefined;
      };
      verify_file_access_chain: {
        Args: { p_org: string };
        Returns: {
          checked_records: number;
          first_broken_id: number;
          ok: boolean;
        }[];
      };
      withdraw_expense_report: {
        Args: { p_expected_version: number; p_note?: string; p_report: string };
        Returns: {
          approved_at: string | null;
          approved_by: string | null;
          archived_at: string | null;
          archived_by: string | null;
          created_at: string;
          created_by: string;
          currency: string;
          event_id: string | null;
          ever_submitted: boolean;
          id: string;
          organization_id: string;
          paid_at: string | null;
          paid_by: string | null;
          payee_contact_id: string | null;
          payment_reference: string;
          purpose: string;
          report_kind: string;
          status: string;
          submitted_at: string | null;
          title: string;
          total_minor: number;
          updated_at: string;
          vendor_name: string;
          version: number;
        };
        SetofOptions: {
          from: "*";
          to: "expense_reports";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      write_audit: {
        Args: {
          p_action: string;
          p_entity_id: string;
          p_entity_type: string;
          p_metadata: Json;
          p_org: string;
        };
        Returns: undefined;
      };
    };
    Enums: {
      app_role: "owner_admin" | "manager_producer" | "crew" | "talent";
      delivery_status: "queued" | "sending" | "delivered" | "failed" | "cancelled";
      document_sensitivity: "operational" | "sensitive";
      extraction_status: "queued" | "processing" | "needs_review" | "accepted" | "failed";
      notification_channel: "in_app" | "sms";
      project_stage:
        | "inquiry"
        | "contracting"
        | "travel_planning"
        | "production"
        | "live"
        | "settlement"
        | "archived";
      travel_status: "proposed" | "approved" | "booked_manually" | "released";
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
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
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
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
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
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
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
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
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
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {
      app_role: ["owner_admin", "manager_producer", "crew", "talent"],
      delivery_status: ["queued", "sending", "delivered", "failed", "cancelled"],
      document_sensitivity: ["operational", "sensitive"],
      extraction_status: ["queued", "processing", "needs_review", "accepted", "failed"],
      notification_channel: ["in_app", "sms"],
      project_stage: [
        "inquiry",
        "contracting",
        "travel_planning",
        "production",
        "live",
        "settlement",
        "archived",
      ],
      travel_status: ["proposed", "approved", "booked_manually", "released"],
    },
  },
} as const;
