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
      client_brief_data: {
        Args: { p_calls?: number; p_client_id: string }
        Returns: Json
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
