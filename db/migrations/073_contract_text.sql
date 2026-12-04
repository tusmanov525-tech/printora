-- 073_contract_text — PO 04.12.2026 sent the new contract text (file «PRINTORA_JJJ_Education_shartnoma_ilovasiz.docx», «2. Shartnoma matni»):
-- sections 1–12 become the common contract text (the title, the preamble and the requisites are drawn by the page).
-- Kept from the earlier PO decision: payment within 10 days after the books are handed over (3.3; the file says 5 bank days),
-- and the contract lasts until the date written on it (11.1; the file says «muddatsiz»). Contracts made before keep their own text.
update contract_template set updated_at = now(), body = btrim($tpl$
1. SHARTNOMA PREDMETI
1.1. Ijrochi Xaridorning buyurtmasiga ko‘ra o‘quv kitoblari, darsliklar, ish daftarlari, metodik qo‘llanmalar, poligrafiya va boshqa bosma mahsulotlarni tayyorlash (dizayn, maketlash, bosib chiqarish, muqovalash, qadoqlash va boshqa kelishilgan ishlar) va/yoki tayyor mahsulotlarni Xaridorga sotish hamda yetkazib berish majburiyatini oladi. Xaridor mahsulot yoki ish natijasini qabul qilib, haqini to‘laydi.
1.2. Har bir buyurtmaning nomi, turi, miqdori, texnik xususiyatlari, formati, qog‘oz turi va zichligi, rangdorligi, sahifalar soni, muqova turi, narxi, to‘lov tartibi, tayyorlash va yetkazish muddati hisob, buyurtma varaqasi yoki spetsifikatsiyada belgilanadi.
1.3. Tomonlar tasdiqlagan hisob, spetsifikatsiya, buyurtma varaqasi, maket va topshirish-qabul qilish hujjatlari ushbu shartnomaning ajralmas qismi hisoblanadi.
1.4. Ushbu shartnoma doirasida tayyor mahsulotlarni sotish va buyurtma asosida ish bajarish munosabatlari yuzaga kelishi mumkin. Tegishli buyurtmaga uning mazmunidan kelib chiqib, Fuqarolik kodeksining oldi-sotdi va/yoki pudrat qoidalari qo‘llanadi.
1.5. Buyurtma Ijrochi narx, muddat va texnik talablar ko‘rsatilgan taklif yuborishi hamda Xaridor uni yozma yoki kelishilgan elektron kanal orqali tasdiqlashi bilan qabul qilingan hisoblanadi.

2. BUYURTMA VA MAKETNI TASDIQLASH
2.1. Individual buyurtmada Ijrochi chop etishdan oldin yakuniy maketni Xaridorga taqdim etadi. Xaridor matn, imlo, raqamlar, rasmlar, logotiplar, sahifalar ketma-ketligi, format, ranglar, muqova va boshqa parametrlarni tekshiradi.
2.2. Xaridor maketni «Tasdiqlandi» yoki «Chop etishga ruxsat» mazmunidagi yozma yoki elektron xabar bilan tasdiqlaydi. Ijrochi tasdiqdan keyin ishlab chiqarishni boshlaydi.
2.3. Xaridor tasdiqlagan maketdagi, Ijrochi o‘zgartirmagan matn, imlo, raqam, rasm, dizayn va mazmuniy xatolar uchun Xaridor javobgar. Ijrochi tasdiqlangan maketdan o‘z aybi bilan chetga chiqishi oqibatidagi xatolar uchun javobgar.
2.4. Tasdiqlangan maketga o‘zgartirish faqat Tomonlarning yozma kelishuvi bilan amalga oshiriladi. Narx va muddat qayta hisoblanishi mumkin.
2.5. Xaridor taqdim etgan matn, rasm, logotip, kitob va boshqa materiallarni ko‘paytirish hamda chop etish uchun zarur huquq va ruxsatlarga ega ekanini kafolatlaydi. Uchinchi shaxslarning huquqlari buzilishi Xaridor taqdim etgan materiallar bilan bog‘liq bo‘lsa, Xaridor qonunchilikka muvofiq javobgar bo‘ladi.
2.6. Ijrochi Xaridor materiallaridan faqat buyurtmani bajarish maqsadida foydalanadi, agar Tomonlar boshqacha yozma kelishmagan bo‘lsa.

3. NARX VA TO‘LOV TARTIBI
3.1. Har bir buyurtma narxi buyurtma qabul qilinayotgan vaqtda Ijrochi taqdim etgan hisob yoki spetsifikatsiyada belgilanadi. Xaridor tasdiqlagan buyurtma narxi, hajm va texnik talablar o‘zgarmasa, bir tomonlama o‘zgartirilmaydi.
3.2. To‘lov tartibi har bir buyurtma bo‘yicha alohida kelishiladi va hisob/spetsifikatsiyada ko‘rsatiladi. Tomonlar 100 foiz oldindan to‘lov, qisman oldindan to‘lov va qolgan summani topshirishda to‘lash yoki kechiktirilgan to‘lov muddatini belgilashlari mumkin.
3.3. Alohida buyurtmada to‘lov muddati ko‘rsatilmagan bo‘lsa, Xaridor mahsulot topshirilgan yoki ish natijasi qabul qilish uchun taqdim etilgan kundan boshlab 10 (o‘n) kun ichida to‘liq to‘lovni amalga oshiradi.
3.4. To‘lov bank o‘tkazmasi yoki qonunchilikda ruxsat etilgan boshqa usulda, tegishli hisob-kitob va fiskal hujjatlarni rasmiylashtirgan holda amalga oshiriladi.
3.5. To‘lov Ijrochining bank hisobvarag‘iga pul kelib tushgan yoki qonunchilikka muvofiq to‘lov amalga oshirilganini tasdiqlovchi hujjat rasmiylashtirilgan paytda bajarilgan hisoblanadi.
3.6. Xaridor to‘lovni kechiktirsa, Ijrochi yozma ogohlantirish yuborib, qarzdorlik bartaraf etilguniga qadar yangi buyurtmalarni yoki hali topshirilmagan mahsulotni berishni qonunchilikka zid bo‘lmagan doirada to‘xtatib turishga haqli.
3.7. Yetkazib berish, dizayn, maketlash, tahrirlash, qadoqlash va boshqa qo‘shimcha xizmatlar narxga kiritilgan-kiritilmagani hisob yoki spetsifikatsiyada alohida ko‘rsatiladi.

4. TAYYORLASH, TOPSHIRISH VA QABUL QILISH
4.1. Mahsulot Ijrochining ishlab chiqarish joyida tayyorlanadi. U Ijrochining omboridan olib ketiladi yoki Xaridor ko‘rsatgan manzilga, agar bu xizmat va uning narxi buyurtmada kelishilgan bo‘lsa, yetkaziladi.
4.2. Tayyorlash va yetkazish muddatlari har bir buyurtmada belgilanadi. Xaridor maketni yoki zarur materiallarni kech taqdim etishi, parametrlarni o‘zgartirishi yoxud to‘lovni kechiktirishi sababli muddat tegishli davrga uzaytirilishi mumkin.
4.3. Mahsulot topshirilishi hisobvaraq-faktura, yuk xati, topshirish-qabul qilish dalolatnomasi yoki qonunchilikda nazarda tutilgan boshqa hujjat bilan rasmiylashtiriladi.
4.4. Xaridor mahsulotni qabul qilayotganda uning miqdori, turi, qadoqlanishi va ko‘zga ko‘rinadigan holatini tekshiradi. Aniqlangan kamomad yoki ko‘rinadigan nuqsonlar hujjatda qayd etiladi.
4.5. Xaridor mahsulotni qabul qilishdan asossiz bosh tortsa, Ijrochi mahsulot topshirishga tayyorligini yozma yoki elektron ravishda bildiradi. Xaridor sababli yuzaga kelgan saqlash yoki qayta yetkazishning oqilona, hujjatlashtirilgan xarajatlari Xaridor zimmasiga yuklanishi mumkin.
4.6. Qabul qilish hujjatining imzolanishi yashirin nuqsonlar bo‘yicha qonuniy talablarni o‘z-o‘zidan bekor qilmaydi.

5. INDIVIDUAL BUYURTMA, BEKOR QILISH VA QAYTARISH
5.1. Xaridorning individual talablari asosida tayyorlangan, maketi yoki texnik parametrlari Xaridor tomonidan tasdiqlangan va sifatli bajarilgan bosma mahsulotlar Xaridorning fikri o‘zgargani, ehtiyoji qolmagani, miqdorni ortiqcha deb topgani yoki boshqa Xaridorga bog‘liq sabablar bilan qaytarib olinmaydi va ularning haqi qaytarilmaydi. Ushbu qoida qonunchilikda belgilangan majburiy huquq va kafolatlarni cheklamaydi.
5.2. Xaridor tasdiqlangan buyurtmani ishlab chiqarish boshlanishidan oldin bekor qilsa, bekor qilish shartlari Tomonlar kelishuvi bilan belgilanadi. Ishlab chiqarish boshlanganidan keyin bekor qilish so‘ralganda, Xaridor shu buyurtma bo‘yicha amalda bajarilgan ishlar qiymatini hamda hujjatlar bilan tasdiqlangan, qaytarib bo‘lmaydigan materiallar va boshqa bevosita xarajatlarni qoplaydi. Hisob-kitob qonunchilikka muvofiq amalga oshiriladi.
5.3. Mahsulot Ijrochining aybi bilan tasdiqlangan maket, spetsifikatsiya, miqdor yoki kelishilgan sifat talablariga mos kelmasa, Xaridor qonunchilik va shartnomaga muvofiq nuqsonni bepul bartaraf etish, mahsulotni qayta tayyorlash, narxni mutanosib kamaytirish yoki boshqa tegishli talabni qo‘yishga haqli.
5.4. Tayyor, standart va individual xususiyatga ega bo‘lmagan mahsulotlarni qaytarish yoki almashtirish masalasi mahsulot turi, nuqson mavjudligi va qonunchilik talablaridan kelib chiqib hal etiladi. Ushbu shartnoma qonunda belgilangan huquqlarni cheklamaydi.

6. SIFAT VA NUQSONLAR
6.1. Mahsulot sifati buyurtmada kelishilgan texnik parametrlar, tasdiqlangan maket va majburiy standartlarga muvofiq bo‘lishi kerak.
6.2. Miqdor, format, muqova, sahifalar soni yoki tashqi ko‘rinishdagi ko‘zga ko‘rinadigan kamchiliklar qabul qilish vaqtida tekshiriladi va hujjatda qayd etiladi. Qabul qilishda aniqlash imkoni bo‘lmagan yashirin nuqsonlar aniqlanganidan keyin oqilona muddatda, imkon qadar 5 (besh) ish kuni ichida Ijrochiga yozma bildiriladi.
6.3. Bildirishnomada buyurtma raqami, mahsulot miqdori, nuqson tavsifi va fotosurat yoki boshqa dalillar keltiriladi. Zarur bo‘lsa, Tomonlar mahsulotni birgalikda ko‘zdan kechirib, dalolatnoma tuzadilar.
6.4. Nuqson Ijrochining aybi bilan yuzaga kelgani aniqlansa, Ijrochi nuqson xususiyati va Tomonlar kelishuviga qarab mahsulotni qayta tayyorlaydi, nuqsonni bartaraf etadi yoki qonunchilikda nazarda tutilgan boshqa chorani qo‘llaydi.
6.5. Xaridor tasdiqlagan maketda mavjud bo‘lgan va Ijrochi o‘zgartirmagan xato, noto‘g‘ri ma’lumot yoki dizayn kamchiligi ishlab chiqarish nuqsoni hisoblanmaydi.

7. TOMONLARNING HUQUQ VA MAJBURIYATLARI
7.1. Ijrochi buyurtmani kelishilgan talablar asosida bajarish, narx va muddat haqida ma’lumot berish, tasdiqlash talab qilinadigan maketni taqdim etish, mahsulotni kelishilgan muddatda topshirish va o‘z aybi bilan yuzaga kelgan nuqsonlar bo‘yicha qonunchilik hamda shartnomaga muvofiq choralar ko‘rishga majbur.
7.2. Ijrochi buyurtma talablari noaniq yoki bajarish uchun yetarli bo‘lmagan hollarda qo‘shimcha ma’lumot so‘rashga, shartlarni kelishishga va qonunchilikka zid bo‘lmagan hollarda buyurtmani qabul qilishni rad etishga haqli.
7.3. Xaridor buyurtma uchun zarur va to‘g‘ri ma’lumot hamda materiallarni taqdim etish, maketni o‘z vaqtida tekshirish va tasdiqlash, to‘lovni o‘z vaqtida amalga oshirish, mahsulotni qabul qilish hamda taqdim etgan materiallariga zarur huquqlari borligini ta’minlashga majbur.
7.4. Xaridor buyurtma holati, tayyorlash muddati va mahsulot sifati yuzasidan ma’lumot olishga, aniqlangan kamchiliklar bo‘yicha asoslantirilgan talab bildirishga haqli.

8. TOMONLARNING JAVOBGARLIGI
8.1. Tomonlar majburiyatlarni bajarmagan yoki lozim darajada bajarmagan taqdirda O‘zbekiston Respublikasi qonunchiligi va ushbu shartnomaga muvofiq javobgar bo‘ladilar.
8.2. Xaridor to‘lovni kechiktirgan taqdirda, tegishli buyurtma yoki qo‘shimcha kelishuvda penya miqdori belgilangan bo‘lsa, penya shu kelishuvga muvofiq hisoblanadi. Penya belgilanmagan bo‘lsa, javobgarlik qonunchilikka muvofiq aniqlanadi.
8.3. Ijrochi tayyorlash muddatini o‘z aybi bilan buzgan taqdirda, Tomonlar tegishli buyurtmada penya yoki boshqa javobgarlik choralarini belgilashlari mumkin. Bunday shart bo‘lmasa, qonunchilik qo‘llanadi.
8.4. Xaridor taqdim etgan materiallar yoki tasdiqlagan maketdagi xatolar, shuningdek Xaridor ma’lumot yoki tasdiqni kechiktirishi oqibatlari uchun Ijrochi javobgar bo‘lmaydi, agar oqibatlar Ijrochining aybi bilan yuzaga kelmagan bo‘lsa.

9. FORS-MAJOR
9.1. Tomonlar favqulodda va oldini olib bo‘lmaydigan yengib bo‘lmas kuch holatlari sababli majburiyatlarini bajara olmagan taqdirda, qonunchilikda belgilangan tartibda javobgarlikdan ozod etilishi mumkin.
9.2. Bunday holatga duch kelgan Tomon ikkinchi Tomonni imkon qadar tez, lekin holat ma’lum bo‘lganidan keyin 5 (besh) ish kunidan kechiktirmay xabardor qiladi va mavjud tasdiqlovchi hujjatlarni taqdim etadi.
9.3. Fors-major holati undan oldin yuzaga kelgan va muddati kelgan to‘lov majburiyatlarini o‘z-o‘zidan bekor qilmaydi.

10. NIZOLARNI HAL QILISH
10.1. Kelishmovchiliklar, avvalo, muzokara va yozma talabnoma yuborish orqali hal etiladi.
10.2. Talabnomaga javob berish muddati u olingan kundan boshlab 10 (o‘n) ish kuni, agar qonunchilikda boshqa muddat nazarda tutilmagan bo‘lsa.
10.3. Kelishuvga erishilmagan taqdirda, nizo O‘zbekiston Respublikasi qonunchiligida belgilangan sudlovga tegishlilik qoidalariga muvofiq vakolatli sudda ko‘rib chiqiladi.

11. SHARTNOMANING AMAL QILISHI VA BEKOR QILINISHI
11.1. Ushbu shartnoma Tomonlar imzolagan kundan kuchga kiradi va unda ko‘rsatilgan muddatgacha amal qiladi.
11.2. Har bir Tomon ikkinchi Tomonni kamida 30 (o‘ttiz) kalendar kun oldin yozma xabardor qilib, kelgusidagi yangi buyurtmalar bo‘yicha shartnomani bekor qilish tashabbusi bilan chiqishi mumkin. Bekor qilishgacha qabul qilingan buyurtmalar, bajarilgan ishlar, topshirilgan mahsulotlar va qarzdorlik bo‘yicha majburiyatlar to‘liq bajarilguniga qadar saqlanadi.
11.3. O‘zgartirish va qo‘shimchalar yozma shaklda rasmiylashtirilib, Tomonlar yoki vakolatli vakillari tomonidan tasdiqlangandagina kuchga ega bo‘ladi.
11.4. Shartnoma bekor qilinishi bekor qilish sanasigacha yuzaga kelgan to‘lov, mahsulotni qabul qilish, nuqsonlar va javobgarlik bo‘yicha majburiyatlarni bekor qilmaydi.

12. YAKUNIY QOIDALAR
12.1. Ushbu shartnomada tartibga solinmagan masalalarda O‘zbekiston Respublikasi qonunchiligi qo‘llanadi.
12.2. Elektron raqamli imzo bilan tasdiqlangan elektron hujjatlar qonunchilikda belgilangan tartibda tan olinadi. Oddiy elektron pochta yoki messenjer orqali yuborilgan buyurtma, maket va tasdiqlar Tomonlar ularni o‘zaro kelishilgan aloqa kanali deb tan olgan taqdirda dalil sifatida foydalanilishi mumkin.
12.3. Shartnoma o‘zbek tilida ikki nusxada tuzildi, har bir nusxa bir xil yuridik kuchga ega. Har bir Tomonga bittadan nusxa beriladi.
12.4. Har bir buyurtmaga oid hisob, spetsifikatsiya, tasdiqlangan maket va topshirish-qabul qilish hujjatlari ushbu shartnomaning ajralmas qismi hisoblanadi.
$tpl$, E' 
') where id = 1;
