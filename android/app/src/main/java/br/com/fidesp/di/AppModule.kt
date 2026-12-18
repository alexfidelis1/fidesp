package br.com.fidesp.di

import android.content.Context
import androidx.room.Room
import br.com.fidesp.BuildConfig
import br.com.fidesp.data.local.CatalogDao
import br.com.fidesp.data.local.FidespDatabase
import br.com.fidesp.data.local.TransactionDao
import br.com.fidesp.data.remote.FidespApi
import com.jakewharton.retrofit2.converter.kotlinx.serialization.asConverterFactory
import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.android.qualifiers.ApplicationContext
import dagger.hilt.components.SingletonComponent
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import retrofit2.Retrofit
import java.util.concurrent.TimeUnit
import javax.inject.Singleton

@Module
@InstallIn(SingletonComponent::class)
object AppModule {

    @Provides
    @Singleton
    fun provideDatabase(@ApplicationContext context: Context): FidespDatabase =
        Room.databaseBuilder(context, FidespDatabase::class.java, "fidesp_offline.db")
            .fallbackToDestructiveMigration()
            .build()

    @Provides
    fun provideTransactionDao(db: FidespDatabase): TransactionDao = db.transactionDao()

    @Provides
    fun provideCatalogDao(db: FidespDatabase): CatalogDao = db.catalogDao()

    @Provides
    @Singleton
    fun provideFidespApi(): FidespApi {
        val json = Json { ignoreUnknownKeys = true }
        val client = OkHttpClient.Builder()
            .connectTimeout(6, TimeUnit.SECONDS)
            .readTimeout(10, TimeUnit.SECONDS)
            .build()

        return Retrofit.Builder()
            .baseUrl(BuildConfig.FIDESP_BASE_URL)
            .client(client)
            .addConverterFactory(json.asConverterFactory("application/json".toMediaType()))
            .build()
            .create(FidespApi::class.java)
    }
}
