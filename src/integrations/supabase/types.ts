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
    PostgrestVersion: "17.2"
  }
  public: {
    Tables: {
      crm_advance_applications: {
        Row: {
          advance_id: number
          amount: number
          applied_at: string
          id: number
          invoice_id: number
          payment_id: number | null
        }
        ComputedFields: never
        Insert: {
          advance_id: number
          amount: number
          applied_at: string
          id?: number
          invoice_id: number
          payment_id?: number | null
        }
        Update: {
          advance_id?: number
          amount?: number
          applied_at?: string
          id?: number
          invoice_id?: number
          payment_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "crm_advance_applications_advance_id_fkey"
            columns: ["advance_id"]
            isOneToOne: false
            referencedRelation: "crm_advances"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_advance_applications_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "crm_invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_advance_applications_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "crm_payments"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_advances: {
        Row: {
          amount: number
          client_id: number | null
          client_label: string | null
          id: number
          note: string | null
          received_at: string
          status: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          client_id?: number | null
          client_label?: string | null
          id?: number
          note?: string | null
          received_at: string
          status?: string
        }
        Update: {
          amount?: number
          client_id?: number | null
          client_label?: string | null
          id?: number
          note?: string | null
          received_at?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "crm_advances_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "crm_clients"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_appointments: {
        Row: {
          client_id: number | null
          created_at: string
          created_by: string | null
          employee_id: string | null
          employee_name: string | null
          ends_at: string
          id: number
          notes: string | null
          room: string | null
          service_id: number | null
          source_ref: string | null
          starts_at: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          client_id?: number | null
          created_at?: string
          created_by?: string | null
          employee_id?: string | null
          employee_name?: string | null
          ends_at: string
          id?: number
          notes?: string | null
          room?: string | null
          service_id?: number | null
          source_ref?: string | null
          starts_at: string
          status?: string
          updated_at?: string
        }
        Update: {
          client_id?: number | null
          created_at?: string
          created_by?: string | null
          employee_id?: string | null
          employee_name?: string | null
          ends_at?: string
          id?: number
          notes?: string | null
          room?: string | null
          service_id?: number | null
          source_ref?: string | null
          starts_at?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "crm_appointments_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "crm_clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_appointments_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "relooking_auth_users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_appointments_service_id_fkey"
            columns: ["service_id"]
            isOneToOne: false
            referencedRelation: "crm_services"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_cash_accounts: {
        Row: {
          code: string
          id: number
          name: string
          opening_balance: number
          opening_date: string
          opening_set: number
        }
        ComputedFields: never
        Insert: {
          code: string
          id: number
          name: string
          opening_balance?: number
          opening_date: string
          opening_set?: number
        }
        Update: {
          code?: string
          id?: number
          name?: string
          opening_balance?: number
          opening_date?: string
          opening_set?: number
        }
        Relationships: []
      }
      crm_cash_closures: {
        Row: {
          closed_at: string
          closed_by: string
          closure_date: string
          counted_cash: number | null
          gap_amount: number | null
          id: number
          note: string | null
          theoretical_cash: number | null
          total_ttc: number
        }
        ComputedFields: never
        Insert: {
          closed_at?: string
          closed_by: string
          closure_date: string
          counted_cash?: number | null
          gap_amount?: number | null
          id?: number
          note?: string | null
          theoretical_cash?: number | null
          total_ttc?: number
        }
        Update: {
          closed_at?: string
          closed_by?: string
          closure_date?: string
          counted_cash?: number | null
          gap_amount?: number | null
          id?: number
          note?: string | null
          theoretical_cash?: number | null
          total_ttc?: number
        }
        Relationships: []
      }
      crm_cash_movements: {
        Row: {
          account_id: number
          advance_id: number | null
          amount: number
          cheque_bank: string | null
          cheque_number: string | null
          client_id: number | null
          counterparty: string | null
          created_at: string
          created_by: string
          description: string | null
          expense_id: number | null
          id: number
          invoice_id: number | null
          kind: string
          method: string
          operation_date: string
          payment_id: number | null
          review_flag: number
          review_reasons: string | null
          source_ref: string | null
          transfer_group: string | null
          updated_at: string
          voided_at: string | null
          voided_by: string | null
        }
        ComputedFields: never
        Insert: {
          account_id: number
          advance_id?: number | null
          amount: number
          cheque_bank?: string | null
          cheque_number?: string | null
          client_id?: number | null
          counterparty?: string | null
          created_at?: string
          created_by: string
          description?: string | null
          expense_id?: number | null
          id?: number
          invoice_id?: number | null
          kind: string
          method: string
          operation_date: string
          payment_id?: number | null
          review_flag?: number
          review_reasons?: string | null
          source_ref?: string | null
          transfer_group?: string | null
          updated_at?: string
          voided_at?: string | null
          voided_by?: string | null
        }
        Update: {
          account_id?: number
          advance_id?: number | null
          amount?: number
          cheque_bank?: string | null
          cheque_number?: string | null
          client_id?: number | null
          counterparty?: string | null
          created_at?: string
          created_by?: string
          description?: string | null
          expense_id?: number | null
          id?: number
          invoice_id?: number | null
          kind?: string
          method?: string
          operation_date?: string
          payment_id?: number | null
          review_flag?: number
          review_reasons?: string | null
          source_ref?: string | null
          transfer_group?: string | null
          updated_at?: string
          voided_at?: string | null
          voided_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "crm_cash_movements_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "crm_cash_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_cash_movements_advance_id_fkey"
            columns: ["advance_id"]
            isOneToOne: false
            referencedRelation: "crm_advances"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_cash_movements_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "crm_clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_cash_movements_expense_id_fkey"
            columns: ["expense_id"]
            isOneToOne: false
            referencedRelation: "crm_expenses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_cash_movements_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "crm_invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_cash_movements_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "crm_payments"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_cheque_banks: {
        Row: {
          id: number
          name: string
        }
        ComputedFields: never
        Insert: {
          id?: number
          name: string
        }
        Update: {
          id?: number
          name?: string
        }
        Relationships: []
      }
      crm_client_followups: {
        Row: {
          client_id: number | null
          created_at: string
          created_by: string
          id: number
          payload_json: string
          row_key: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          client_id?: number | null
          created_at?: string
          created_by: string
          id?: number
          payload_json: string
          row_key: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          client_id?: number | null
          created_at?: string
          created_by?: string
          id?: number
          payload_json?: string
          row_key?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "crm_client_followups_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "crm_clients"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_clients: {
        Row: {
          active: number
          address: string | null
          birth_date: string | null
          city: string | null
          civility: string | null
          country: string | null
          created_at: string
          email: string | null
          first_name: string
          id: number
          kind: string
          last_name: string
          notes: string | null
          origin: string | null
          phone: string | null
          postal_code: string | null
          reliability: string | null
          source_ref: string | null
          updated_at: string
          vaccination: string | null
        }
        ComputedFields: never
        Insert: {
          active?: number
          address?: string | null
          birth_date?: string | null
          city?: string | null
          civility?: string | null
          country?: string | null
          created_at?: string
          email?: string | null
          first_name: string
          id?: number
          kind?: string
          last_name: string
          notes?: string | null
          origin?: string | null
          phone?: string | null
          postal_code?: string | null
          reliability?: string | null
          source_ref?: string | null
          updated_at?: string
          vaccination?: string | null
        }
        Update: {
          active?: number
          address?: string | null
          birth_date?: string | null
          city?: string | null
          civility?: string | null
          country?: string | null
          created_at?: string
          email?: string | null
          first_name?: string
          id?: number
          kind?: string
          last_name?: string
          notes?: string | null
          origin?: string | null
          phone?: string | null
          postal_code?: string | null
          reliability?: string | null
          source_ref?: string | null
          updated_at?: string
          vaccination?: string | null
        }
        Relationships: []
      }
      crm_expense_categories: {
        Row: {
          active: number
          id: number
          name: string
        }
        ComputedFields: never
        Insert: {
          active?: number
          id?: number
          name: string
        }
        Update: {
          active?: number
          id?: number
          name?: string
        }
        Relationships: []
      }
      crm_expenses: {
        Row: {
          amount_ttc: number
          beneficiary: string | null
          category: string
          created_at: string
          created_by: string
          expense_date: string
          id: number
          label: string | null
          movement_id: number | null
          note: string | null
          payment_method: string
          source_ref: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          amount_ttc: number
          beneficiary?: string | null
          category: string
          created_at?: string
          created_by: string
          expense_date: string
          id?: number
          label?: string | null
          movement_id?: number | null
          note?: string | null
          payment_method: string
          source_ref?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          amount_ttc?: number
          beneficiary?: string | null
          category?: string
          created_at?: string
          created_by?: string
          expense_date?: string
          id?: number
          label?: string | null
          movement_id?: number | null
          note?: string | null
          payment_method?: string
          source_ref?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      crm_invoice_items: {
        Row: {
          discount_ttc: number
          id: number
          invoice_id: number
          label: string
          quantity: number
          service_id: number | null
          tax_rate: number
          unit_price_ttc: number
        }
        ComputedFields: never
        Insert: {
          discount_ttc?: number
          id?: number
          invoice_id: number
          label: string
          quantity?: number
          service_id?: number | null
          tax_rate?: number
          unit_price_ttc?: number
        }
        Update: {
          discount_ttc?: number
          id?: number
          invoice_id?: number
          label?: string
          quantity?: number
          service_id?: number | null
          tax_rate?: number
          unit_price_ttc?: number
        }
        Relationships: [
          {
            foreignKeyName: "crm_invoice_items_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "crm_invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_invoice_items_service_id_fkey"
            columns: ["service_id"]
            isOneToOne: false
            referencedRelation: "crm_services"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_invoices: {
        Row: {
          client_id: number | null
          created_at: string
          created_by: string | null
          employee_id: string | null
          employee_name: string | null
          id: number
          internal_comment: string | null
          invoice_number: string
          issued_at: string
          paid_ttc: number
          payment_mode: string | null
          source_ref: string | null
          status: string
          subtotal_ht: number
          tax_amount: number
          total_ttc: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          client_id?: number | null
          created_at?: string
          created_by?: string | null
          employee_id?: string | null
          employee_name?: string | null
          id?: number
          internal_comment?: string | null
          invoice_number: string
          issued_at: string
          paid_ttc?: number
          payment_mode?: string | null
          source_ref?: string | null
          status?: string
          subtotal_ht?: number
          tax_amount?: number
          total_ttc?: number
          updated_at?: string
        }
        Update: {
          client_id?: number | null
          created_at?: string
          created_by?: string | null
          employee_id?: string | null
          employee_name?: string | null
          id?: number
          internal_comment?: string | null
          invoice_number?: string
          issued_at?: string
          paid_ttc?: number
          payment_mode?: string | null
          source_ref?: string | null
          status?: string
          subtotal_ht?: number
          tax_amount?: number
          total_ttc?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "crm_invoices_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "crm_clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_invoices_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "relooking_auth_users"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_migrations: {
        Row: {
          applied_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          applied_at?: string
          version: number
        }
        Update: {
          applied_at?: string
          version?: number
        }
        Relationships: []
      }
      crm_payments: {
        Row: {
          amount_ttc: number
          created_at: string
          created_by: string | null
          id: number
          invoice_id: number
          method: string
          note: string | null
          paid_at: string
          reference: string | null
          source_ref: string | null
        }
        ComputedFields: never
        Insert: {
          amount_ttc: number
          created_at?: string
          created_by?: string | null
          id?: number
          invoice_id: number
          method: string
          note?: string | null
          paid_at: string
          reference?: string | null
          source_ref?: string | null
        }
        Update: {
          amount_ttc?: number
          created_at?: string
          created_by?: string | null
          id?: number
          invoice_id?: number
          method?: string
          note?: string | null
          paid_at?: string
          reference?: string | null
          source_ref?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "crm_payments_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "crm_invoices"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_provenances: {
        Row: {
          active: number
          created_at: string
          id: number
          name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: number
          created_at?: string
          id?: number
          name: string
          updated_at?: string
        }
        Update: {
          active?: number
          created_at?: string
          id?: number
          name?: string
          updated_at?: string
        }
        Relationships: []
      }
      crm_services: {
        Row: {
          active: number
          category: string
          created_at: string
          duration_minutes: number
          id: number
          name: string
          price_ttc: number
          sessions: number
          source_ref: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: number
          category?: string
          created_at?: string
          duration_minutes?: number
          id?: number
          name: string
          price_ttc?: number
          sessions?: number
          source_ref?: string | null
          updated_at?: string
        }
        Update: {
          active?: number
          category?: string
          created_at?: string
          duration_minutes?: number
          id?: number
          name?: string
          price_ttc?: number
          sessions?: number
          source_ref?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      crm_tx_lock: {
        Row: {
          expires_at: string | null
          holder: string | null
          id: number
        }
        ComputedFields: never
        Insert: {
          expires_at?: string | null
          holder?: string | null
          id: number
        }
        Update: {
          expires_at?: string | null
          holder?: string | null
          id?: number
        }
        Relationships: []
      }
      relooking_auth_users: {
        Row: {
          active: number
          can_bill: number
          can_chart: number
          can_online_sale: number
          can_schedule: number
          color: string
          contract_end: string | null
          created_at: string | null
          display_name: string
          employee_name: string
          id: string
          legacy_role: string
          login: string
          password_hash: string | null
          perms_json: string | null
          role: string
          sex: string
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          active?: number
          can_bill?: number
          can_chart?: number
          can_online_sale?: number
          can_schedule?: number
          color?: string
          contract_end?: string | null
          created_at?: string | null
          display_name: string
          employee_name: string
          id: string
          legacy_role?: string
          login: string
          password_hash?: string | null
          perms_json?: string | null
          role?: string
          sex?: string
          updated_at?: string | null
        }
        Update: {
          active?: number
          can_bill?: number
          can_chart?: number
          can_online_sale?: number
          can_schedule?: number
          color?: string
          contract_end?: string | null
          created_at?: string | null
          display_name?: string
          employee_name?: string
          id?: string
          legacy_role?: string
          login?: string
          password_hash?: string | null
          perms_json?: string | null
          role?: string
          sex?: string
          updated_at?: string | null
        }
        Relationships: []
      }
      relooking_official: {
        Row: {
          dataset_json: string
          dataset_key: string
          imported_at: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          dataset_json: string
          dataset_key: string
          imported_at?: string
          updated_at?: string
        }
        Update: {
          dataset_json?: string
          dataset_key?: string
          imported_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      relooking_state: {
        Row: {
          state_json: string
          state_key: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          state_json: string
          state_key: string
          updated_at?: string
        }
        Update: {
          state_json?: string
          state_key?: string
          updated_at?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      crm_exec: { Args: { do_commit?: boolean; stmts: Json }; Returns: Json }
      crm_fold: { Args: { v: string }; Returns: string }
      last_day: { Args: { d: string }; Returns: string }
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
