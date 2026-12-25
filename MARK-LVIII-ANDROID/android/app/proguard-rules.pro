-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod
-keepclassmembers class kotlinx.serialization.json.** { *; }
-keepclassmembers class com.marklviii.assistant.data.remote.** {
    *** Companion;
    kotlinx.serialization.KSerializer serializer(...);
}
-keep,includedescriptorclasses class com.marklviii.assistant.data.remote.**$$serializer { *; }
-keep class com.marklviii.assistant.data.local.** { *; }
-dontwarn okhttp3.**
-dontwarn okio.**
