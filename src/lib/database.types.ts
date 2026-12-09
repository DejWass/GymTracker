
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "default_plan_exercises": {
                  Row: {
                    "day_label": string,"day_position": number,"exercise_id": string,"position": number,"reps_max": number,"reps_min": number,"rest_seconds": number,"rir_max": number,"rir_min": number,"sets": number,"superset_key": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "day_label": string,"day_position": number,"exercise_id": string,"position": number,"reps_max": number,"reps_min": number,"rest_seconds": number,"rir_max": number,"rir_min": number,"sets": number,"superset_key"?: string | null
                  }
                  Update: {
                    "day_label"?: string,"day_position"?: number,"exercise_id"?: string,"position"?: number,"reps_max"?: number,"reps_min"?: number,"rest_seconds"?: number,"rir_max"?: number,"rir_min"?: number,"sets"?: number,"superset_key"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "default_plan_exercises_exercise_id_fkey"
      columns: ["exercise_id"]
isOneToOne: false
      referencedRelation: "exercises"
      referencedColumns: ["id"]
    }
                  ]
                },"deleted_sessions": {
                  Row: {
                    "deleted_at": string,"id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "deleted_at"?: string,"id": string,"user_id": string
                  }
                  Update: {
                    "deleted_at"?: string,"id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "deleted_sessions_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"equipment": {
                  Row: {
                    "created_at": string,"created_by": string | null,"id": string,"manufacturer": string | null,"name": string,"note": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"manufacturer"?: string | null,"name": string,"note"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"manufacturer"?: string | null,"name"?: string,"note"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "equipment_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"equipment_favorites": {
                  Row: {
                    "created_at": string,"equipment_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"equipment_id": string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"equipment_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "equipment_favorites_equipment_id_fkey"
      columns: ["equipment_id"]
isOneToOne: false
      referencedRelation: "equipment"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "equipment_favorites_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"exercise_equipment": {
                  Row: {
                    "created_at": string,"created_by": string | null,"equipment_id": string,"exercise_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"equipment_id": string,"exercise_id": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"equipment_id"?: string,"exercise_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "exercise_equipment_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "exercise_equipment_equipment_id_fkey"
      columns: ["equipment_id"]
isOneToOne: false
      referencedRelation: "equipment"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "exercise_equipment_exercise_id_fkey"
      columns: ["exercise_id"]
isOneToOne: false
      referencedRelation: "exercises"
      referencedColumns: ["id"]
    }
                  ]
                },"exercises": {
                  Row: {
                    "created_at": string,"created_by": string | null,"id": string,"name": string,"primary_muscle": string,"secondary_muscles": (string)[],"tracking_type": string,"weight_convention": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"id": string,"name": string,"primary_muscle": string,"secondary_muscles"?: (string)[],"tracking_type"?: string,"weight_convention": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"name"?: string,"primary_muscle"?: string,"secondary_muscles"?: (string)[],"tracking_type"?: string,"weight_convention"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "exercises_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"group_invites": {
                  Row: {
                    "code_hash": string,"created_at": string,"expires_at": string,"group_id": string,"id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "code_hash": string,"created_at"?: string,"expires_at": string,"group_id": string,"id"?: string
                  }
                  Update: {
                    "code_hash"?: string,"created_at"?: string,"expires_at"?: string,"group_id"?: string,"id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "group_invites_group_id_fkey"
      columns: ["group_id"]
isOneToOne: false
      referencedRelation: "groups"
      referencedColumns: ["id"]
    }
                  ]
                },"group_members": {
                  Row: {
                    "group_id": string,"joined_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "group_id": string,"joined_at"?: string,"user_id": string
                  }
                  Update: {
                    "group_id"?: string,"joined_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "group_members_group_id_fkey"
      columns: ["group_id"]
isOneToOne: false
      referencedRelation: "groups"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "group_members_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"groups": {
                  Row: {
                    "created_at": string,"id": string,"name": string,"owner_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"name": string,"owner_id": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"name"?: string,"owner_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "groups_owner_id_fkey"
      columns: ["owner_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"invite_attempts": {
                  Row: {
                    "attempted_at": string,"id": number,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "attempted_at"?: string,"id"?: never,"user_id": string
                  }
                  Update: {
                    "attempted_at"?: string,"id"?: never,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "invite_attempts_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"member_settings": {
                  Row: {
                    "bodyweight_kg": number | null,"updated_at": string,"user_id": string,"weight_steps": NonNullable<Json>
                  }
                  ComputedFields: never
                  Insert: {
                    "bodyweight_kg"?: number | null,"updated_at"?: string,"user_id": string,"weight_steps"?: NonNullable<Json>
                  }
                  Update: {
                    "bodyweight_kg"?: number | null,"updated_at"?: string,"user_id"?: string,"weight_steps"?: NonNullable<Json>
                  }
                  Relationships: [
                    {
      foreignKeyName: "member_settings_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "created_at": string,"display_name": string,"id": string,"share_progress": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"display_name": string,"id": string,"share_progress"?: boolean
                  }
                  Update: {
                    "created_at"?: string,"display_name"?: string,"id"?: string,"share_progress"?: boolean
                  }
                  Relationships: [
                    
                  ]
                },"workout_plan_days": {
                  Row: {
                    "id": string,"label": string,"plan_id": string,"position": number,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: string,"label": string,"plan_id": string,"position": number,"user_id": string
                  }
                  Update: {
                    "id"?: string,"label"?: string,"plan_id"?: string,"position"?: number,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "workout_plan_days_plan_id_user_id_fkey"
      columns: ["plan_id","user_id"]
isOneToOne: false
      referencedRelation: "workout_plans"
      referencedColumns: ["id","user_id"]
    }
                  ]
                },"workout_plan_exercises": {
                  Row: {
                    "day_id": string,"equipment_id": string | null,"exercise_id": string,"id": string,"position": number,"reps_max": number,"reps_min": number,"rest_seconds": number,"rir_max": number,"rir_min": number,"sets": number,"superset_key": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "day_id": string,"equipment_id"?: string | null,"exercise_id": string,"id"?: string,"position": number,"reps_max": number,"reps_min": number,"rest_seconds": number,"rir_max": number,"rir_min": number,"sets": number,"superset_key"?: string | null,"user_id": string
                  }
                  Update: {
                    "day_id"?: string,"equipment_id"?: string | null,"exercise_id"?: string,"id"?: string,"position"?: number,"reps_max"?: number,"reps_min"?: number,"rest_seconds"?: number,"rir_max"?: number,"rir_min"?: number,"sets"?: number,"superset_key"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "workout_plan_exercises_day_id_user_id_fkey"
      columns: ["day_id","user_id"]
isOneToOne: false
      referencedRelation: "workout_plan_days"
      referencedColumns: ["id","user_id"]
    },{
      foreignKeyName: "workout_plan_exercises_equipment_id_fkey"
      columns: ["equipment_id"]
isOneToOne: false
      referencedRelation: "equipment"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "workout_plan_exercises_exercise_id_fkey"
      columns: ["exercise_id"]
isOneToOne: false
      referencedRelation: "exercises"
      referencedColumns: ["id"]
    }
                  ]
                },"workout_plans": {
                  Row: {
                    "activated_at": string | null,"created_at": string,"id": string,"name": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "activated_at"?: string | null,"created_at"?: string,"id"?: string,"name": string,"user_id": string
                  }
                  Update: {
                    "activated_at"?: string | null,"created_at"?: string,"id"?: string,"name"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "workout_plans_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"workout_sessions": {
                  Row: {
                    "bodyweight_kg": number | null,"completed_at": string | null,"day_label": string,"id": string,"last_mutation_id": string | null,"revision": number,"started_at": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "bodyweight_kg"?: number | null,"completed_at"?: string | null,"day_label": string,"id": string,"last_mutation_id"?: string | null,"revision"?: number,"started_at": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "bodyweight_kg"?: number | null,"completed_at"?: string | null,"day_label"?: string,"id"?: string,"last_mutation_id"?: string | null,"revision"?: number,"started_at"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "workout_sessions_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"workout_sets": {
                  Row: {
                    "completed": boolean,"drop_set": boolean,"duration_seconds": number | null,"equipment": string | null,"equipment_id": string | null,"exercise_id": string,"exercise_name": string,"exercise_position": number,"id": string,"primary_muscle": string,"reps": number | null,"rir": number | null,"rir_unknown": boolean,"session_id": string,"set_number": number,"target_snapshot": NonNullable<Json>,"tracking_type": string,"user_id": string,"warmup": boolean,"weight_convention": string,"weight_kg": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "completed"?: boolean,"drop_set"?: boolean,"duration_seconds"?: number | null,"equipment"?: string | null,"equipment_id"?: string | null,"exercise_id": string,"exercise_name": string,"exercise_position": number,"id": string,"primary_muscle": string,"reps"?: number | null,"rir"?: number | null,"rir_unknown"?: boolean,"session_id": string,"set_number": number,"target_snapshot"?: NonNullable<Json>,"tracking_type"?: string,"user_id": string,"warmup"?: boolean,"weight_convention": string,"weight_kg"?: number | null
                  }
                  Update: {
                    "completed"?: boolean,"drop_set"?: boolean,"duration_seconds"?: number | null,"equipment"?: string | null,"equipment_id"?: string | null,"exercise_id"?: string,"exercise_name"?: string,"exercise_position"?: number,"id"?: string,"primary_muscle"?: string,"reps"?: number | null,"rir"?: number | null,"rir_unknown"?: boolean,"session_id"?: string,"set_number"?: number,"target_snapshot"?: NonNullable<Json>,"tracking_type"?: string,"user_id"?: string,"warmup"?: boolean,"weight_convention"?: string,"weight_kg"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "workout_sets_equipment_id_fkey"
      columns: ["equipment_id"]
isOneToOne: false
      referencedRelation: "equipment"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "workout_sets_exercise_id_fkey"
      columns: ["exercise_id"]
isOneToOne: false
      referencedRelation: "exercises"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "workout_sets_session_id_user_id_fkey"
      columns: ["session_id","user_id"]
isOneToOne: false
      referencedRelation: "workout_sessions"
      referencedColumns: ["id","user_id"]
    }
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "activate_plan":
{ Args: { "p_plan_id": string }; Returns: undefined
                           },
"active_plan_id":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"can_see_profile":
{ Args: { "u": string }; Returns: boolean
                           },
"can_see_progress":
{ Args: { "u": string }; Returns: boolean
                           },
"create_plan":
{ Args: { "p_copy_from"?: string,"p_name": string,"p_source"?: string }; Returns: string
                           },
"delete_my_account":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"delete_plan":
{ Args: { "p_plan_id": string }; Returns: undefined
                           },
"delete_session":
{ Args: { "p_expected_revision": number,"p_id": string }; Returns: undefined
                           },
"fill_plan_from_default":
{ Args: { "p_plan": string,"p_uid": string }; Returns: undefined
                           },
"is_member":
{ Args: { "g": string }; Returns: boolean
                           },
"issue_invite":
{ Args: { "p_group": string,"p_ttl_hours"?: number }; Returns: string
                           },
"previous_sets":
{ Args: { "p_exercise_ids": (string)[] }; Returns: {
              "completed_at": string,"duration_seconds": number,"equipment": string,"equipment_id": string,"exercise_id": string,"reps": number,"rir": number,"rir_unknown": boolean,"set_number": number,"weight_convention": string,"weight_kg": number
            }[]
                           },
"redeem_invite":
{ Args: { "p_code": string }; Returns: string
                           },
"rename_plan":
{ Args: { "p_name": string,"p_plan_id": string }; Returns: undefined
                           },
"reset_plan":
{ Args: { "p_plan_id"?: string }; Returns: undefined
                           },
"save_plan":
{ Args: { "p_days": Json,"p_plan_id"?: string }; Returns: undefined
                           },
"save_session":
{ Args: { "p_expected_revision": number,"p_session": Json }; Returns: number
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

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "public": {
          Enums: {
            
          }
        }
} as const
