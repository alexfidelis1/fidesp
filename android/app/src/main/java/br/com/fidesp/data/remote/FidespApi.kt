package br.com.fidesp.data.remote

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject
import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.Header
import retrofit2.http.POST
import retrofit2.http.Query

@Serializable
data class HealthResponse(val status: String, val app: String, val db: String)

@Serializable
data class LoginRequest(val email: String, val senha: String)

@Serializable
data class AuthUserDto(val id: String, val nome: String, val email: String)

@Serializable
data class LoginResponse(val token: String, val user: AuthUserDto)

@Serializable
data class SyncMutationDto(
    val mutation_id: String,
    val entity_type: String,
    val workspace_id: String,
    val client_updated_at: String,
    val payload: JsonObject
)

@Serializable
data class SyncBatchRequest(val mutations: List<SyncMutationDto>)

@Serializable
data class SyncBatchResultItem(
    val mutation_id: String,
    val status: String,
    val error: String? = null
)

@Serializable
data class SyncBatchResponse(
    val results: List<SyncBatchResultItem>,
    val serverTime: String
)

interface FidespApi {
    @GET("api/health")
    suspend fun health(): Response<HealthResponse>

    @POST("api/auth/login")
    suspend fun login(@Body body: LoginRequest): LoginResponse

    @POST("api/sync/batch")
    suspend fun syncBatch(
        @Header("Authorization") bearer: String,
        @Body body: SyncBatchRequest
    ): SyncBatchResponse

    @GET("api/sync/delta")
    suspend fun syncDelta(
        @Header("Authorization") bearer: String,
        @Query("workspace_id") workspaceId: String,
        @Query("since") sinceIso: String
    ): JsonObject
}
