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
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      agent_actions: {
        Row: {
          agent_id: string
          approval: string
          body: string | null
          created_at: string
          decided_at: string | null
          decision_note: string | null
          external_id: string
          id: string
          kind: string
          meta: NonNullable<Json>
          owner_id: string
          permission: string | null
          picked_up_at: string | null
          review: string
          review_note: string | null
          reviewed_at: string | null
          run_id: string | null
          title: string
          updated_at: string
          url: string | null
        }
        ComputedFields: never
        Insert: {
          agent_id: string
          approval?: string
          body?: string | null
          created_at?: string
          decided_at?: string | null
          decision_note?: string | null
          external_id: string
          id?: string
          kind: string
          meta?: NonNullable<Json>
          owner_id?: string
          permission?: string | null
          picked_up_at?: string | null
          review?: string
          review_note?: string | null
          reviewed_at?: string | null
          run_id?: string | null
          title: string
          updated_at?: string
          url?: string | null
        }
        Update: {
          agent_id?: string
          approval?: string
          body?: string | null
          created_at?: string
          decided_at?: string | null
          decision_note?: string | null
          external_id?: string
          id?: string
          kind?: string
          meta?: NonNullable<Json>
          owner_id?: string
          permission?: string | null
          picked_up_at?: string | null
          review?: string
          review_note?: string | null
          reviewed_at?: string | null
          run_id?: string | null
          title?: string
          updated_at?: string
          url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "agent_actions_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "agents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_actions_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "agent_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_departments: {
        Row: {
          about: string
          color: string
          created_at: string
          created_by_agent_id: string | null
          id: string
          is_core: boolean
          key: string | null
          name: string
          owner_id: string
          position: number
          reason: string | null
          short_name: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          about?: string
          color: string
          created_at?: string
          created_by_agent_id?: string | null
          id?: string
          is_core?: boolean
          key?: string | null
          name: string
          owner_id?: string
          position?: number
          reason?: string | null
          short_name?: string | null
          updated_at?: string
        }
        Update: {
          about?: string
          color?: string
          created_at?: string
          created_by_agent_id?: string | null
          id?: string
          is_core?: boolean
          key?: string | null
          name?: string
          owner_id?: string
          position?: number
          reason?: string | null
          short_name?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "agent_departments_created_by_agent_id_fkey"
            columns: ["created_by_agent_id"]
            isOneToOne: false
            referencedRelation: "agents"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_keys: {
        Row: {
          agent_id: string | null
          created_at: string
          first_used_at: string | null
          id: string
          key_hash: string
          key_hint: string
          label: string
          last_used_at: string | null
          owner_id: string
          revoked_at: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          agent_id?: string | null
          created_at?: string
          first_used_at?: string | null
          id?: string
          key_hash: string
          key_hint: string
          label?: string
          last_used_at?: string | null
          owner_id?: string
          revoked_at?: string | null
          updated_at?: string
        }
        Update: {
          agent_id?: string | null
          created_at?: string
          first_used_at?: string | null
          id?: string
          key_hash?: string
          key_hint?: string
          label?: string
          last_used_at?: string | null
          owner_id?: string
          revoked_at?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "agent_keys_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "agents"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_links: {
        Row: {
          action_id: string
          created_at: string
          direction: string
          entity_id: string
          entity_type: string
          id: string
          owner_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          action_id: string
          created_at?: string
          direction: string
          entity_id: string
          entity_type: string
          id?: string
          owner_id?: string
          updated_at?: string
        }
        Update: {
          action_id?: string
          created_at?: string
          direction?: string
          entity_id?: string
          entity_type?: string
          id?: string
          owner_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "agent_links_action_id_fkey"
            columns: ["action_id"]
            isOneToOne: false
            referencedRelation: "agent_actions"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_permissions: {
        Row: {
          agent_id: string
          created_at: string
          id: string
          label: string
          level: string
          owner_id: string
          permission: string
          position: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          agent_id: string
          created_at?: string
          id?: string
          label: string
          level?: string
          owner_id?: string
          permission: string
          position?: number
          updated_at?: string
        }
        Update: {
          agent_id?: string
          created_at?: string
          id?: string
          label?: string
          level?: string
          owner_id?: string
          permission?: string
          position?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "agent_permissions_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "agents"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_runs: {
        Row: {
          agent_id: string
          created_at: string
          error: string | null
          external_id: string
          finished_at: string | null
          id: string
          owner_id: string
          started_at: string
          status: string
          summary: string | null
          trigger: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          agent_id: string
          created_at?: string
          error?: string | null
          external_id: string
          finished_at?: string | null
          id?: string
          owner_id?: string
          started_at?: string
          status?: string
          summary?: string | null
          trigger?: string
          updated_at?: string
        }
        Update: {
          agent_id?: string
          created_at?: string
          error?: string | null
          external_id?: string
          finished_at?: string | null
          id?: string
          owner_id?: string
          started_at?: string
          status?: string
          summary?: string | null
          trigger?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "agent_runs_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "agents"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_wake_hooks: {
        Row: {
          agent_id: string
          created_at: string
          id: string
          last_status: string | null
          last_woken_at: string | null
          owner_id: string
          updated_at: string
          url_host: string
          vault_secret_id: string
        }
        ComputedFields: never
        Insert: {
          agent_id: string
          created_at?: string
          id?: string
          last_status?: string | null
          last_woken_at?: string | null
          owner_id?: string
          updated_at?: string
          url_host: string
          vault_secret_id: string
        }
        Update: {
          agent_id?: string
          created_at?: string
          id?: string
          last_status?: string | null
          last_woken_at?: string | null
          owner_id?: string
          updated_at?: string
          url_host?: string
          vault_secret_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "agent_wake_hooks_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: true
            referencedRelation: "agents"
            referencedColumns: ["id"]
          },
        ]
      }
      agents: {
        Row: {
          cadence: string
          created_at: string
          created_by_agent_id: string | null
          department_id: string | null
          first_connected_at: string | null
          grok_conversation_id: string | null
          heads_department_id: string | null
          home_department_id: string | null
          id: string
          is_new: boolean
          jobs: string[]
          last_run_at: string | null
          last_seen_at: string | null
          name: string
          origin: string
          other_chat_at: string | null
          owner_id: string
          position: number
          purpose: string
          reason: string | null
          retired_at: string | null
          role: string
          runs_on: string
          slug: string
          state: string
          tools: string[]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          cadence?: string
          created_at?: string
          created_by_agent_id?: string | null
          department_id?: string | null
          first_connected_at?: string | null
          grok_conversation_id?: string | null
          heads_department_id?: string | null
          home_department_id?: string | null
          id?: string
          is_new?: boolean
          jobs?: string[]
          last_run_at?: string | null
          last_seen_at?: string | null
          name: string
          origin?: string
          other_chat_at?: string | null
          owner_id?: string
          position?: number
          purpose?: string
          reason?: string | null
          retired_at?: string | null
          role?: string
          runs_on?: string
          slug: string
          state?: string
          tools?: string[]
          updated_at?: string
        }
        Update: {
          cadence?: string
          created_at?: string
          created_by_agent_id?: string | null
          department_id?: string | null
          first_connected_at?: string | null
          grok_conversation_id?: string | null
          heads_department_id?: string | null
          home_department_id?: string | null
          id?: string
          is_new?: boolean
          jobs?: string[]
          last_run_at?: string | null
          last_seen_at?: string | null
          name?: string
          origin?: string
          other_chat_at?: string | null
          owner_id?: string
          position?: number
          purpose?: string
          reason?: string | null
          retired_at?: string | null
          role?: string
          runs_on?: string
          slug?: string
          state?: string
          tools?: string[]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "agents_created_by_agent_id_fkey"
            columns: ["created_by_agent_id"]
            isOneToOne: false
            referencedRelation: "agents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agents_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "agent_departments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agents_heads_department_id_fkey"
            columns: ["heads_department_id"]
            isOneToOne: false
            referencedRelation: "agent_departments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agents_home_department_id_fkey"
            columns: ["home_department_id"]
            isOneToOne: false
            referencedRelation: "agent_departments"
            referencedColumns: ["id"]
          },
        ]
      }
      attention_dismissals: {
        Row: {
          created_at: string
          dismissed_at: string
          id: string
          note_id: string
          owner_id: string
          reason: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          dismissed_at?: string
          id?: string
          note_id: string
          owner_id?: string
          reason: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          dismissed_at?: string
          id?: string
          note_id?: string
          owner_id?: string
          reason?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "attention_dismissals_note_id_fkey"
            columns: ["note_id"]
            isOneToOne: false
            referencedRelation: "notes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attention_dismissals_note_id_fkey"
            columns: ["note_id"]
            isOneToOne: false
            referencedRelation: "v_open_action_items"
            referencedColumns: ["note_id"]
          },
          {
            foreignKeyName: "attention_dismissals_note_id_fkey"
            columns: ["note_id"]
            isOneToOne: false
            referencedRelation: "v_recent_notes"
            referencedColumns: ["note_id"]
          },
          {
            foreignKeyName: "attention_dismissals_note_id_fkey"
            columns: ["note_id"]
            isOneToOne: false
            referencedRelation: "v_untagged_or_stale"
            referencedColumns: ["note_id"]
          },
        ]
      }
      calls: {
        Row: {
          action_items: NonNullable<Json>
          attendees: NonNullable<Json>
          call_date: string | null
          client_id: string | null
          created_at: string
          decisions: NonNullable<Json>
          id: string
          note_id: string | null
          owner_id: string
          source_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          action_items?: NonNullable<Json>
          attendees?: NonNullable<Json>
          call_date?: string | null
          client_id?: string | null
          created_at?: string
          decisions?: NonNullable<Json>
          id?: string
          note_id?: string | null
          owner_id?: string
          source_id?: string | null
          updated_at?: string
        }
        Update: {
          action_items?: NonNullable<Json>
          attendees?: NonNullable<Json>
          call_date?: string | null
          client_id?: string | null
          created_at?: string
          decisions?: NonNullable<Json>
          id?: string
          note_id?: string | null
          owner_id?: string
          source_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "calls_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calls_note_id_fkey"
            columns: ["note_id"]
            isOneToOne: false
            referencedRelation: "notes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calls_note_id_fkey"
            columns: ["note_id"]
            isOneToOne: false
            referencedRelation: "v_open_action_items"
            referencedColumns: ["note_id"]
          },
          {
            foreignKeyName: "calls_note_id_fkey"
            columns: ["note_id"]
            isOneToOne: false
            referencedRelation: "v_recent_notes"
            referencedColumns: ["note_id"]
          },
          {
            foreignKeyName: "calls_note_id_fkey"
            columns: ["note_id"]
            isOneToOne: false
            referencedRelation: "v_untagged_or_stale"
            referencedColumns: ["note_id"]
          },
          {
            foreignKeyName: "calls_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: true
            referencedRelation: "sources"
            referencedColumns: ["id"]
          },
        ]
      }
      chunks: {
        Row: {
          chunk_index: number
          content: string
          created_at: string
          embedded_at: string | null
          embedding: string | null
          embedding_model: string | null
          fts: unknown
          id: string
          note_id: string
          owner_id: string
          token_count: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          chunk_index: number
          content: string
          created_at?: string
          embedded_at?: string | null
          embedding?: string | null
          embedding_model?: string | null
          fts?: never
          id?: string
          note_id: string
          owner_id?: string
          token_count?: number | null
          updated_at?: string
        }
        Update: {
          chunk_index?: number
          content?: string
          created_at?: string
          embedded_at?: string | null
          embedding?: string | null
          embedding_model?: string | null
          fts?: never
          id?: string
          note_id?: string
          owner_id?: string
          token_count?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "chunks_note_id_fkey"
            columns: ["note_id"]
            isOneToOne: false
            referencedRelation: "notes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chunks_note_id_fkey"
            columns: ["note_id"]
            isOneToOne: false
            referencedRelation: "v_open_action_items"
            referencedColumns: ["note_id"]
          },
          {
            foreignKeyName: "chunks_note_id_fkey"
            columns: ["note_id"]
            isOneToOne: false
            referencedRelation: "v_recent_notes"
            referencedColumns: ["note_id"]
          },
          {
            foreignKeyName: "chunks_note_id_fkey"
            columns: ["note_id"]
            isOneToOne: false
            referencedRelation: "v_untagged_or_stale"
            referencedColumns: ["note_id"]
          },
        ]
      }
      client_frameworks: {
        Row: {
          applied_at: string
          client_id: string
          created_at: string
          framework_id: string
          notes: string | null
          owner_id: string
        }
        ComputedFields: never
        Insert: {
          applied_at?: string
          client_id: string
          created_at?: string
          framework_id: string
          notes?: string | null
          owner_id?: string
        }
        Update: {
          applied_at?: string
          client_id?: string
          created_at?: string
          framework_id?: string
          notes?: string | null
          owner_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_frameworks_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_frameworks_framework_id_fkey"
            columns: ["framework_id"]
            isOneToOne: false
            referencedRelation: "frameworks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_frameworks_framework_id_fkey"
            columns: ["framework_id"]
            isOneToOne: false
            referencedRelation: "v_frameworks_library"
            referencedColumns: ["framework_id"]
          },
        ]
      }
      clients: {
        Row: {
          company: string | null
          created_at: string
          id: string
          industry: string | null
          name: string
          notes: string | null
          owner_id: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          company?: string | null
          created_at?: string
          id?: string
          industry?: string | null
          name: string
          notes?: string | null
          owner_id?: string
          status?: string
          updated_at?: string
        }
        Update: {
          company?: string | null
          created_at?: string
          id?: string
          industry?: string | null
          name?: string
          notes?: string | null
          owner_id?: string
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      digests: {
        Row: {
          content: NonNullable<Json>
          created_at: string
          id: string
          kind: string
          owner_id: string
          period_end: string
          period_start: string
          summary: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          content?: NonNullable<Json>
          created_at?: string
          id?: string
          kind: string
          owner_id?: string
          period_end: string
          period_start: string
          summary?: string | null
          updated_at?: string
        }
        Update: {
          content?: NonNullable<Json>
          created_at?: string
          id?: string
          kind?: string
          owner_id?: string
          period_end?: string
          period_start?: string
          summary?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      framework_offers: {
        Row: {
          created_at: string
          framework_id: string
          offer_id: string
          owner_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          framework_id: string
          offer_id: string
          owner_id?: string
        }
        Update: {
          created_at?: string
          framework_id?: string
          offer_id?: string
          owner_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "framework_offers_framework_id_fkey"
            columns: ["framework_id"]
            isOneToOne: false
            referencedRelation: "frameworks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "framework_offers_framework_id_fkey"
            columns: ["framework_id"]
            isOneToOne: false
            referencedRelation: "v_frameworks_library"
            referencedColumns: ["framework_id"]
          },
          {
            foreignKeyName: "framework_offers_offer_id_fkey"
            columns: ["offer_id"]
            isOneToOne: false
            referencedRelation: "offers"
            referencedColumns: ["id"]
          },
        ]
      }
      frameworks: {
        Row: {
          ai_summary: string | null
          ai_summary_at: string | null
          body: string | null
          created_at: string
          description: string | null
          id: string
          name: string
          note_id: string | null
          owner_id: string
          updated_at: string
          use_when: string | null
        }
        ComputedFields: never
        Insert: {
          ai_summary?: string | null
          ai_summary_at?: string | null
          body?: string | null
          created_at?: string
          description?: string | null
          id?: string
          name: string
          note_id?: string | null
          owner_id?: string
          updated_at?: string
          use_when?: string | null
        }
        Update: {
          ai_summary?: string | null
          ai_summary_at?: string | null
          body?: string | null
          created_at?: string
          description?: string | null
          id?: string
          name?: string
          note_id?: string | null
          owner_id?: string
          updated_at?: string
          use_when?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "frameworks_note_id_fkey"
            columns: ["note_id"]
            isOneToOne: true
            referencedRelation: "notes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "frameworks_note_id_fkey"
            columns: ["note_id"]
            isOneToOne: true
            referencedRelation: "v_open_action_items"
            referencedColumns: ["note_id"]
          },
          {
            foreignKeyName: "frameworks_note_id_fkey"
            columns: ["note_id"]
            isOneToOne: true
            referencedRelation: "v_recent_notes"
            referencedColumns: ["note_id"]
          },
          {
            foreignKeyName: "frameworks_note_id_fkey"
            columns: ["note_id"]
            isOneToOne: true
            referencedRelation: "v_untagged_or_stale"
            referencedColumns: ["note_id"]
          },
        ]
      }
      ingest_log: {
        Row: {
          created_at: string
          details: NonNullable<Json>
          event: string
          external_id: string | null
          id: string
          level: string
          origin: string | null
          owner_id: string
          source_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          details?: NonNullable<Json>
          event: string
          external_id?: string | null
          id?: string
          level?: string
          origin?: string | null
          owner_id?: string
          source_id?: string | null
        }
        Update: {
          created_at?: string
          details?: NonNullable<Json>
          event?: string
          external_id?: string | null
          id?: string
          level?: string
          origin?: string | null
          owner_id?: string
          source_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ingest_log_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "sources"
            referencedColumns: ["id"]
          },
        ]
      }
      note_tags: {
        Row: {
          added_by: string
          created_at: string
          note_id: string
          owner_id: string
          tag_id: string
        }
        ComputedFields: never
        Insert: {
          added_by?: string
          created_at?: string
          note_id: string
          owner_id?: string
          tag_id: string
        }
        Update: {
          added_by?: string
          created_at?: string
          note_id?: string
          owner_id?: string
          tag_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "note_tags_note_id_fkey"
            columns: ["note_id"]
            isOneToOne: false
            referencedRelation: "notes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "note_tags_note_id_fkey"
            columns: ["note_id"]
            isOneToOne: false
            referencedRelation: "v_open_action_items"
            referencedColumns: ["note_id"]
          },
          {
            foreignKeyName: "note_tags_note_id_fkey"
            columns: ["note_id"]
            isOneToOne: false
            referencedRelation: "v_recent_notes"
            referencedColumns: ["note_id"]
          },
          {
            foreignKeyName: "note_tags_note_id_fkey"
            columns: ["note_id"]
            isOneToOne: false
            referencedRelation: "v_untagged_or_stale"
            referencedColumns: ["note_id"]
          },
          {
            foreignKeyName: "note_tags_tag_id_fkey"
            columns: ["tag_id"]
            isOneToOne: false
            referencedRelation: "tags"
            referencedColumns: ["id"]
          },
        ]
      }
      notes: {
        Row: {
          body: string
          client_id: string | null
          content_updated_at: string
          created_at: string
          embedded_at: string | null
          fts: unknown
          id: string
          note_date: string
          owner_id: string
          source_id: string | null
          summary: string | null
          tagged_at: string | null
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          body: string
          client_id?: string | null
          content_updated_at?: string
          created_at?: string
          embedded_at?: string | null
          fts?: never
          id?: string
          note_date?: string
          owner_id?: string
          source_id?: string | null
          summary?: string | null
          tagged_at?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          body?: string
          client_id?: string | null
          content_updated_at?: string
          created_at?: string
          embedded_at?: string | null
          fts?: never
          id?: string
          note_date?: string
          owner_id?: string
          source_id?: string | null
          summary?: string | null
          tagged_at?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "notes_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notes_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "sources"
            referencedColumns: ["id"]
          },
        ]
      }
      offers: {
        Row: {
          ai_summary: string | null
          ai_summary_at: string | null
          created_at: string
          deliverables: NonNullable<Json>
          description: string | null
          id: string
          ideal_client: string | null
          name: string
          note_id: string | null
          owner_id: string
          price_range: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          ai_summary?: string | null
          ai_summary_at?: string | null
          created_at?: string
          deliverables?: NonNullable<Json>
          description?: string | null
          id?: string
          ideal_client?: string | null
          name: string
          note_id?: string | null
          owner_id?: string
          price_range?: string | null
          updated_at?: string
        }
        Update: {
          ai_summary?: string | null
          ai_summary_at?: string | null
          created_at?: string
          deliverables?: NonNullable<Json>
          description?: string | null
          id?: string
          ideal_client?: string | null
          name?: string
          note_id?: string | null
          owner_id?: string
          price_range?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "offers_note_id_fkey"
            columns: ["note_id"]
            isOneToOne: true
            referencedRelation: "notes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "offers_note_id_fkey"
            columns: ["note_id"]
            isOneToOne: true
            referencedRelation: "v_open_action_items"
            referencedColumns: ["note_id"]
          },
          {
            foreignKeyName: "offers_note_id_fkey"
            columns: ["note_id"]
            isOneToOne: true
            referencedRelation: "v_recent_notes"
            referencedColumns: ["note_id"]
          },
          {
            foreignKeyName: "offers_note_id_fkey"
            columns: ["note_id"]
            isOneToOne: true
            referencedRelation: "v_untagged_or_stale"
            referencedColumns: ["note_id"]
          },
        ]
      }
      owner_aliases: {
        Row: {
          alias: string
          created_at: string
          id: string
          owner_id: string
        }
        ComputedFields: never
        Insert: {
          alias: string
          created_at?: string
          id?: string
          owner_id: string
        }
        Update: {
          alias?: string
          created_at?: string
          id?: string
          owner_id?: string
        }
        Relationships: []
      }
      projects: {
        Row: {
          client_id: string | null
          created_at: string
          description: string | null
          end_date: string | null
          id: string
          name: string
          owner_id: string
          start_date: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          client_id?: string | null
          created_at?: string
          description?: string | null
          end_date?: string | null
          id?: string
          name: string
          owner_id?: string
          start_date?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          client_id?: string | null
          created_at?: string
          description?: string | null
          end_date?: string | null
          id?: string
          name?: string
          owner_id?: string
          start_date?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "projects_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      scheduled_calls: {
        Row: {
          agenda: string | null
          call_id: string | null
          client_id: string | null
          created_at: string
          duration_min: number
          id: string
          meeting_url: string | null
          owner_id: string
          starts_at: string
          status: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          agenda?: string | null
          call_id?: string | null
          client_id?: string | null
          created_at?: string
          duration_min?: number
          id?: string
          meeting_url?: string | null
          owner_id?: string
          starts_at: string
          status?: string
          title: string
          updated_at?: string
        }
        Update: {
          agenda?: string | null
          call_id?: string | null
          client_id?: string | null
          created_at?: string
          duration_min?: number
          id?: string
          meeting_url?: string | null
          owner_id?: string
          starts_at?: string
          status?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "scheduled_calls_call_id_fkey"
            columns: ["call_id"]
            isOneToOne: false
            referencedRelation: "calls"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scheduled_calls_call_id_fkey"
            columns: ["call_id"]
            isOneToOne: false
            referencedRelation: "v_open_action_items"
            referencedColumns: ["call_id"]
          },
          {
            foreignKeyName: "scheduled_calls_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      sources: {
        Row: {
          client_id: string | null
          content_hash: string
          created_at: string
          external_id: string | null
          id: string
          ingested_at: string
          occurred_at: string | null
          origin: string
          owner_id: string
          raw_content: string | null
          type: string
          updated_at: string
          url: string | null
        }
        ComputedFields: never
        Insert: {
          client_id?: string | null
          content_hash: string
          created_at?: string
          external_id?: string | null
          id?: string
          ingested_at?: string
          occurred_at?: string | null
          origin?: string
          owner_id?: string
          raw_content?: string | null
          type: string
          updated_at?: string
          url?: string | null
        }
        Update: {
          client_id?: string | null
          content_hash?: string
          created_at?: string
          external_id?: string | null
          id?: string
          ingested_at?: string
          occurred_at?: string | null
          origin?: string
          owner_id?: string
          raw_content?: string | null
          type?: string
          updated_at?: string
          url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sources_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      tags: {
        Row: {
          created_at: string
          id: string
          kind: string
          name: string
          owner_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          kind: string
          name: string
          owner_id?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          kind?: string
          name?: string
          owner_id?: string
          updated_at?: string
        }
        Relationships: []
      }
      tasks: {
        Row: {
          action_item_id: string | null
          call_id: string | null
          client_id: string | null
          completed_at: string | null
          created_at: string
          description: string | null
          due_date: string | null
          id: string
          owner_id: string
          position: number
          project_id: string | null
          source: string
          status: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          action_item_id?: string | null
          call_id?: string | null
          client_id?: string | null
          completed_at?: string | null
          created_at?: string
          description?: string | null
          due_date?: string | null
          id?: string
          owner_id?: string
          position?: number
          project_id?: string | null
          source?: string
          status?: string
          title: string
          updated_at?: string
        }
        Update: {
          action_item_id?: string | null
          call_id?: string | null
          client_id?: string | null
          completed_at?: string | null
          created_at?: string
          description?: string | null
          due_date?: string | null
          id?: string
          owner_id?: string
          position?: number
          project_id?: string | null
          source?: string
          status?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "tasks_call_id_fkey"
            columns: ["call_id"]
            isOneToOne: false
            referencedRelation: "calls"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_call_id_fkey"
            columns: ["call_id"]
            isOneToOne: false
            referencedRelation: "v_open_action_items"
            referencedColumns: ["call_id"]
          },
          {
            foreignKeyName: "tasks_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      v_client_timeline: {
        Row: {
          call_id: string | null
          client_id: string | null
          client_name: string | null
          client_status: string | null
          created_at: string | null
          event_date: string | null
          event_type: string | null
          framework_id: string | null
          note_id: string | null
          source_type: string | null
          source_url: string | null
          summary: string | null
          title: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      v_frameworks_library: {
        Row: {
          description: string | null
          framework_id: string | null
          last_used: string | null
          linked_offers: Json | null
          name: string | null
          note_id: string | null
          source_url: string | null
          topic_tags: string[] | null
          updated_at: string | null
          usage_count: number | null
          use_when: string | null
          used_with_clients: string[] | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "frameworks_note_id_fkey"
            columns: ["note_id"]
            isOneToOne: true
            referencedRelation: "notes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "frameworks_note_id_fkey"
            columns: ["note_id"]
            isOneToOne: true
            referencedRelation: "v_open_action_items"
            referencedColumns: ["note_id"]
          },
          {
            foreignKeyName: "frameworks_note_id_fkey"
            columns: ["note_id"]
            isOneToOne: true
            referencedRelation: "v_recent_notes"
            referencedColumns: ["note_id"]
          },
          {
            foreignKeyName: "frameworks_note_id_fkey"
            columns: ["note_id"]
            isOneToOne: true
            referencedRelation: "v_untagged_or_stale"
            referencedColumns: ["note_id"]
          },
        ]
      }
      v_open_action_items: {
        Row: {
          action_item_id: string | null
          call_date: string | null
          call_id: string | null
          client_id: string | null
          client_name: string | null
          days_open: number | null
          due_date: string | null
          due_raw: string | null
          is_mine: boolean | null
          note_id: string | null
          note_title: string | null
          overdue: boolean | null
          owner: string | null
          owner_scope: string | null
          source_url: string | null
          text: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "calls_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      v_recent_notes: {
        Row: {
          client_id: string | null
          client_name: string | null
          created_at: string | null
          custom_tags: string[] | null
          date_tags: string[] | null
          is_auto_tagged: boolean | null
          is_embedded: boolean | null
          note_date: string | null
          note_id: string | null
          source_origin: string | null
          source_tags: string[] | null
          source_type: string | null
          source_url: string | null
          summary: string | null
          title: string | null
          topic_tags: string[] | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "notes_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      v_untagged_or_stale: {
        Row: {
          client_id: string | null
          note_date: string | null
          note_id: string | null
          reasons: string[] | null
          source_type: string | null
          source_url: string | null
          title: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "notes_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      action_owner_scope: {
        Args: { p_attendees?: Json; p_owner: string }
        Returns: string
      }
      bot_authenticate: { Args: { p_key_hash: string }; Returns: Json }
      bot_check_in: {
        Args: {
          p_agent: string
          p_chat?: string
          p_key_agent?: string
          p_owner: string
        }
        Returns: Json
      }
      bot_connect: {
        Args: {
          p_agent: string
          p_chat?: string
          p_department?: string
          p_jobs?: string[]
          p_key_agent?: string
          p_name: string
          p_owner: string
          p_purpose?: string
        }
        Returns: Json
      }
      bot_create_agent: {
        Args: {
          p_agent: string
          p_chat?: string
          p_jobs: string[]
          p_key_agent?: string
          p_name: string
          p_owner: string
          p_purpose: string
          p_reason: string
        }
        Returns: Json
      }
      bot_create_department: {
        Args: {
          p_about: string
          p_agent: string
          p_chat?: string
          p_key_agent?: string
          p_name: string
          p_owner: string
          p_reason: string
        }
        Returns: Json
      }
      bot_decisions: { Args: { p_agent: string }; Returns: Json }
      bot_finish_run: {
        Args: {
          p_agent: string
          p_chat?: string
          p_key_agent?: string
          p_owner: string
          p_run: string
          p_status: string
          p_summary?: string
        }
        Returns: Json
      }
      bot_get_client: {
        Args: {
          p_agent: string
          p_chat?: string
          p_client: string
          p_key_agent?: string
          p_owner: string
        }
        Returns: Json
      }
      bot_get_decisions: {
        Args: {
          p_agent: string
          p_chat?: string
          p_key_agent?: string
          p_owner: string
        }
        Returns: Json
      }
      bot_get_note: {
        Args: {
          p_agent: string
          p_chat?: string
          p_from?: number
          p_key_agent?: string
          p_note: string
          p_owner: string
        }
        Returns: Json
      }
      bot_get_reviews: {
        Args: {
          p_agent: string
          p_chat?: string
          p_key_agent?: string
          p_owner: string
        }
        Returns: Json
      }
      bot_list_team: {
        Args: {
          p_agent: string
          p_chat?: string
          p_key_agent?: string
          p_owner: string
        }
        Returns: Json
      }
      bot_log_action: {
        Args: {
          p_agent: string
          p_body?: string
          p_chat?: string
          p_external_id: string
          p_key_agent?: string
          p_kind: string
          p_links?: Json
          p_owner: string
          p_permission?: string
          p_run: string
          p_title: string
          p_url?: string
        }
        Returns: Json
      }
      bot_mark_picked_up: {
        Args: {
          p_action: string
          p_agent: string
          p_chat?: string
          p_key_agent?: string
          p_owner: string
        }
        Returns: Json
      }
      bot_note_begin: {
        Args: {
          p_agent: string
          p_chat?: string
          p_client?: string
          p_content: string
          p_hash: string
          p_key_agent?: string
          p_owner: string
          p_title: string
        }
        Returns: Json
      }
      bot_note_saved: {
        Args: { p_action: string; p_note: string; p_owner: string }
        Returns: undefined
      }
      bot_open: {
        Args: {
          p_agent: string
          p_chat?: string
          p_key_agent?: string
          p_owner: string
        }
        Returns: {
          cadence: string
          created_at: string
          created_by_agent_id: string | null
          department_id: string | null
          first_connected_at: string | null
          grok_conversation_id: string | null
          heads_department_id: string | null
          home_department_id: string | null
          id: string
          is_new: boolean
          jobs: string[]
          last_run_at: string | null
          last_seen_at: string | null
          name: string
          origin: string
          other_chat_at: string | null
          owner_id: string
          position: number
          purpose: string
          reason: string | null
          retired_at: string | null
          role: string
          runs_on: string
          slug: string
          state: string
          tools: string[]
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "agents"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      bot_profile: { Args: { p_agent: string }; Returns: Json }
      bot_readable_notes: {
        Args: { p_agent: string; p_notes: string[] }
        Returns: string[]
      }
      bot_review_action: {
        Args: {
          p_action: string
          p_agent: string
          p_chat?: string
          p_key_agent?: string
          p_note?: string
          p_owner: string
          p_verdict: string
        }
        Returns: Json
      }
      bot_scope: {
        Args: {
          p_agent: string
          p_chat?: string
          p_client?: string
          p_key_agent?: string
          p_owner: string
        }
        Returns: Json
      }
      bot_start_run: {
        Args: {
          p_agent: string
          p_chat?: string
          p_external_id: string
          p_key_agent?: string
          p_owner: string
          p_trigger?: string
        }
        Returns: Json
      }
      client_brief_data: {
        Args: { p_calls?: number; p_client_id: string }
        Returns: Json
      }
      create_agent: {
        Args: {
          p_by?: string
          p_cadence?: string
          p_department?: string
          p_jobs?: string[]
          p_name: string
          p_purpose: string
          p_reason?: string
          p_tools?: string[]
        }
        Returns: string
      }
      create_department: {
        Args: {
          p_about?: string
          p_by?: string
          p_color?: string
          p_move?: string[]
          p_name: string
          p_reason?: string
          p_short_name?: string
        }
        Returns: string
      }
      decide_agent_action: {
        Args: { p_action_id: string; p_decision: string; p_note?: string }
        Returns: boolean
      }
      dismiss_attention: {
        Args: { p_note_id: string; p_reason?: string }
        Returns: number
      }
      hybrid_search: {
        Args: {
          date_from?: string
          date_to?: string
          filter_client_id?: string
          filter_tags?: string[]
          full_text_weight?: number
          match_count?: number
          query_embedding?: string
          query_text: string
          rrf_k?: number
          semantic_weight?: number
        }
        Returns: {
          chunk_id: string
          chunk_index: number
          client_id: string
          content: string
          keyword_rank: number
          note_date: string
          note_id: string
          note_title: string
          score: number
          semantic_rank: number
          similarity: number
          source_id: string
          source_origin: string
          source_type: string
          source_url: string
        }[]
      }
      install_starter_team: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      internal_secret_digest: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      is_brain_owner: { Args: { uid: string }; Returns: boolean }
      is_owner_attendee: { Args: { p_attendees: Json }; Returns: boolean }
      match_chunks: {
        Args: {
          date_from?: string
          date_to?: string
          filter_client_id?: string
          filter_tags?: string[]
          match_count?: number
          min_similarity?: number
          query_embedding: string
        }
        Returns: {
          chunk_id: string
          chunk_index: number
          client_id: string
          content: string
          note_date: string
          note_id: string
          note_title: string
          similarity: number
          source_id: string
          source_origin: string
          source_type: string
          source_url: string
        }[]
      }
      notes_needing_work: {
        Args: { max_rows?: number; work: string }
        Returns: {
          note_id: string
        }[]
      }
      request_embedding_run: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      set_action_item_done: {
        Args: { p_call_id: string; p_done?: boolean; p_item_id: string }
        Returns: boolean
      }
      set_task_status: {
        Args: { p_position?: number; p_status: string; p_task_id: string }
        Returns: boolean
      }
      try_date: { Args: { p: string }; Returns: string }
      upsert_daily_digest: {
        Args: { p_day: string; p_run?: Json }
        Returns: string
      }
      wake_hook_read: {
        Args: { p_agent: string; p_owner: string }
        Returns: Json
      }
      wake_hook_save: {
        Args: {
          p_agent: string
          p_host: string
          p_key: string
          p_owner: string
          p_url: string
        }
        Returns: undefined
      }
      weekly_review_data: {
        Args: { p_end: string; p_start: string }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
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
    Enums: {},
  },
} as const
