/**
 * Pure automatic member gender identification and one-click group selection helpers
 * for Google Sheets customer records (Call Everyone, Call All Men, Call All Women/Girls).
 * Uses explicit sheet Gender/Sex/Title columns first, then name honorifics,
 * then high-precision Indian & international first-name + middle-name cues.
 */

import type { MemberGender, SheetCustomer } from '../types/calling';

export type CallGroupTarget = 'everyone' | 'men' | 'women';

export interface MemberGenderDetection {
  gender: MemberGender;
  source: 'column' | 'salutation' | 'name' | 'notes' | 'unknown';
}

const GENDER_HEADER_PATTERN =
  /^(gender|sex|male\s*\/\s*female|m\s*\/\s*f|salutation|title|prefix|category|group)$/i;

const EXPLICIT_MALE_VALUES = new Set([
  'm',
  'male',
  'man',
  'men',
  'boy',
  'boys',
  'mr',
  'mr.',
  'shri',
  'sri',
  'sir',
  'gentleman',
  'gents',
  'master',
  'purush',
  'पुरुष',
  'लड़का',
  'लडका',
  'आदमी',
]);

const EXPLICIT_FEMALE_VALUES = new Set([
  'f',
  'female',
  'woman',
  'women',
  'girl',
  'girls',
  'ms',
  'ms.',
  'mrs',
  'mrs.',
  'miss',
  'smt',
  'smt.',
  'kumari',
  'km',
  'km.',
  'madam',
  "ma'am",
  'maam',
  'lady',
  'ladies',
  'mahila',
  'महिला',
  'लड़की',
  'लडकी',
  'औरत',
]);

const MALE_SALUTATION_PREFIX = /^(?:mr\.?|shri\.?|sri\.?|sir|master|sardar)\s+/i;
const FEMALE_SALUTATION_PREFIX = /^(?:mrs\.?|ms\.?|miss\.?|smt\.?|kumari|km\.?|madam|ma'am|shrimati)\s+/i;

const FEMALE_MIDDLE_OR_LAST_TOKENS = new Set([
  'devi',
  'kumari',
  'kaur',
  'bai',
  'begum',
  'bano',
  'banu',
  'khatoon',
  'khatun',
  'ben',
  'behen',
  'bibi',
]);

const MALE_MIDDLE_TOKENS = new Set(['kumar', 'prasad', 'lal', 'bhai', 'chandra', 'narayan']);

// Curated high-precision dictionary of common Indian & international male first names
const MALE_FIRST_NAMES = new Set([
  'aakash', 'aamir', 'aarav', 'aayush', 'abdul', 'abhay', 'abhijeet', 'abhinav', 'abhishek',
  'adam', 'adarsh', 'aditya', 'aftab', 'ahmad', 'ahmed', 'ajay', 'ajeet', 'ajit', 'akash',
  'akhil', 'akhilesh', 'akshay', 'akshat', 'alam', 'alex', 'ali', 'alok', 'aman', 'amar',
  'amandeep', 'amarjeet', 'amit', 'amitabh', 'amjad', 'amol', 'amrit', 'anand', 'anant',
  'andrew', 'anil', 'anirudh', 'anish', 'ankit', 'ankur', 'ankush', 'anmol', 'anshul',
  'anthony', 'anuj', 'anup', 'anupam', 'anurag', 'aravind', 'arif', 'arjun', 'armaan',
  'arnav', 'arun', 'arvind', 'aryan', 'ashish', 'ashok', 'ashutosh', 'ashwani', 'asif',
  'aslam', 'atharva', 'atul', 'avinash', 'ayush', 'ayushman', 'azhar', 'bablu', 'balaji',
  'balram', 'balwinder', 'benjamin', 'bharat', 'bhaskar', 'bhavesh', 'bhupendra', 'bhushan',
  'bilal', 'brijesh', 'chandan', 'chandra', 'chandrashekhar', 'chetan', 'chirag', 'chris',
  'christian', 'christopher', 'daniel', 'darshan', 'david', 'deepak', 'deepanshu', 'dev',
  'devansh', 'devendra', 'devesh', 'dhananjay', 'dharmendra', 'dhiraj', 'dheeraj', 'dhruv',
  'dilip', 'dinesh', 'dipak', 'divyansh', 'edward', 'eklavya', 'eric', 'faizan', 'farhan',
  'farooq', 'firoz', 'gagan', 'gajendra', 'ganesh', 'gaurav', 'gautam', 'george', 'girish',
  'gopal', 'govind', 'gulshan', 'gurpreet', 'gyanendra', 'hamza', 'hanuman', 'hardik',
  'haresh', 'hari', 'harish', 'harpreet', 'harsh', 'harshal', 'harshit', 'harshvardhan',
  'hasan', 'hemant', 'henry', 'himanshu', 'hitesh', 'hrithik', 'hussain', 'ibrahim', 'imran',
  'inder', 'inderjit', 'irfan', 'ishan', 'ishwar', 'ishaan', 'jack', 'jacob', 'jagdish',
  'jai', 'jaideep', 'jaipal', 'james', 'jatin', 'javed', 'jay', 'jayant', 'jayesh', 'jeetu',
  'jitendra', 'john', 'jonathan', 'joseph', 'joshua', 'jugal', 'kabir', 'kailash', 'kamal',
  'kamlesh', 'kanhaiya', 'kapil', 'karan', 'karthik', 'kartik', 'kartikeya', 'kashif',
  'kaushal', 'kaushik', 'kedar', 'keshav', 'kevin', 'khalid', 'kishan', 'kishore', 'krishna',
  'kuldeep', 'kunal', 'kush', 'kushal', 'lakhan', 'lakshman', 'lakshya', 'lalit', 'lavkush',
  'liam', 'lokesh', 'lucas', 'madan', 'madhav', 'madhusudan', 'mahendra', 'mahesh', 'manan',
  'manav', 'mandeep', 'maneesh', 'mangal', 'manish', 'manoj', 'mark', 'matthew', 'mayank',
  'mayur', 'mehul', 'michael', 'mihir', 'milan', 'mithilesh', 'mithun', 'mohammad',
  'mohammed', 'mohan', 'mohd', 'mohit', 'mohnish', 'mudit', 'mukesh', 'mukul', 'munna',
  'murari', 'mustafa', 'nadeem', 'nagendra', 'nakul', 'naman', 'nand', 'narayan', 'narendra',
  'naresh', 'nasir', 'nathan', 'navdeep', 'naveen', 'navin', 'navneet', 'neeraj', 'nicholas',
  'nihal', 'nikesh', 'nikhil', 'nikunj', 'nilesh', 'niraj', 'niranjan', 'nirmal', 'nishant',
  'nishit', 'nitin', 'nitish', 'noah', 'om', 'omar', 'omkar', 'omprakash', 'pankaj',
  'paramjit', 'paras', 'paresh', 'parminder', 'parth', 'parveen', 'parvez', 'paul', 'pavan',
  'pawan', 'peter', 'piyush', 'prabhakar', 'pradeep', 'pradip', 'pradyumna', 'praful',
  'prajwal', 'prakash', 'pramod', 'pranav', 'pranay', 'pranjal', 'prasad', 'prashant',
  'pratap', 'prateek', 'pratham', 'pratik', 'praveen', 'pravin', 'prem', 'prince', 'prithvi',
  'pulkit', 'puneet', 'punit', 'pushkar', 'pushpendra', 'qasim', 'radheshyam', 'rafiq',
  'raghav', 'raghavendra', 'raghu', 'rahul', 'raj', 'raja', 'rajan', 'rajat', 'rajeev',
  'rajendra', 'rajesh', 'rajiv', 'rajkumar', 'rajneesh', 'rajnish', 'raju', 'rakesh', 'ram',
  'raman', 'ramesh', 'rameshwar', 'ramkumar', 'rana', 'ranbir', 'randeep', 'randhir',
  'ranjan', 'ranjeet', 'ranjit', 'ranveer', 'ranvir', 'rashid', 'ratan', 'raunak', 'ravi',
  'ravikant', 'ravindra', 'rayan', 'rehan', 'reyansh', 'richard', 'rishab', 'rishabh',
  'rishi', 'ritesh', 'ritik', 'ritvik', 'rizwan', 'robert', 'rohan', 'rohit', 'ronak',
  'roshan', 'rudra', 'rupesh', 'ryan', 'saad', 'sachin', 'sagar', 'sahil', 'saif', 'sajid',
  'salim', 'salman', 'samar', 'samarth', 'sameer', 'samir', 'samuel', 'sandeep', 'sandip',
  'sanjay', 'sanjeev', 'sanjiv', 'sankalp', 'sanket', 'santosh', 'saransh', 'sarfaraz',
  'sarthak', 'sarvesh', 'satish', 'satya', 'satyam', 'satyendra', 'saurabh', 'saurav',
  'shahid', 'shahrukh', 'shailendra', 'shailesh', 'shakti', 'shankar', 'shantanu', 'sharad',
  'shashank', 'shashi', 'shashwat', 'shaurya', 'shekhar', 'shishir', 'shiv', 'shiva',
  'shivam', 'shivansh', 'shlok', 'shoaib', 'shrey', 'shreyas', 'shrikant', 'shriram',
  'shubham', 'shubhankar', 'shyam', 'siddhant', 'siddharth', 'siddhartha', 'sidharth',
  'sohail', 'soham', 'sohan', 'somesh', 'somnath', 'sonu', 'sourabh', 'sourav', 'srikant',
  'srinivas', 'stephen', 'subham', 'subhash', 'subodh', 'sudeep', 'sudesh', 'sudhanshu',
  'sudheer', 'sudhir', 'suhail', 'sujal', 'sujeet', 'sujit', 'sukhwinder', 'sumeet', 'sumit',
  'sunder', 'sunil', 'sunny', 'suraj', 'surendra', 'suresh', 'surya', 'sushant', 'sushil',
  'swapnil', 'swaroop', 'syed', 'tanishq', 'tanmay', 'tapan', 'taran', 'tariq', 'tarun',
  'tej', 'tejas', 'thomas', 'tilak', 'timothy', 'tushar', 'uday', 'udit', 'ujjwal', 'umang',
  'umar', 'umesh', 'upendra', 'usman', 'utkarsh', 'vaibhav', 'vansh', 'varun', 'vasant',
  'vasu', 'ved', 'vedant', 'venkat', 'venkatesh', 'vicky', 'vidit', 'vijay', 'vikas',
  'vikash', 'vikram', 'vikramaditya', 'vikrant', 'vimal', 'vinay', 'vinayak', 'vineet',
  'vinit', 'vinod', 'vipin', 'vipul', 'viraj', 'virat', 'virendra', 'virender', 'vishal',
  'vishnu', 'vishwajeet', 'vishwas', 'vivaan', 'vivek', 'waseem', 'wasim', 'william',
  'yash', 'yashpal', 'yashwant', 'yogendra', 'yogesh', 'yusuf', 'yuvraj', 'zafar', 'zaid',
  'zain', 'zubair',
]);

// Curated high-precision dictionary of common Indian & international female first names
const FEMALE_FIRST_NAMES = new Set([
  'aadhya', 'aakanksha', 'aanchal', 'aaradhya', 'aarti', 'aashi', 'aashna', 'aayushi',
  'abigail', 'aditi', 'advika', 'afreen', 'aisha', 'aishwarya', 'akanksha', 'akansha',
  'akshara', 'akshita', 'alia', 'alice', 'alina', 'alisha', 'alka', 'amanda', 'amber',
  'amisha', 'amita', 'amrita', 'amy', 'ananya', 'anamika', 'anandi', 'anchal', 'andrea',
  'angela', 'anika', 'anisha', 'anita', 'anjali', 'anjana', 'anju', 'ankita', 'anna',
  'annapurna', 'anokhi', 'anshika', 'antara', 'anu', 'anubha', 'anupama', 'anuradha',
  'anushka', 'anvi', 'aparna', 'apeksha', 'apurva', 'aradhana', 'aradhya', 'archana',
  'arpita', 'arti', 'aruna', 'arundhati', 'arushi', 'asha', 'ashley', 'ashna', 'ashwini',
  'asma', 'asmita', 'ava', 'avani', 'avantika', 'avni', 'ayesha', 'ayushi', 'babita',
  'barkha', 'beena', 'bhagyashree', 'bhanu', 'bharati', 'bharti', 'bhavana', 'bhavna',
  'bhavya', 'bhoomi', 'bhumi', 'bhumika', 'bindu', 'binita', 'brinda', 'catherine',
  'chahat', 'chaitali', 'champa', 'chanchal', 'chandani', 'chandni', 'chandrika', 'charlotte',
  'charu', 'chavi', 'chhavi', 'chhaya', 'chitra', 'claire', 'damini', 'darshana', 'deeksha',
  'deepa', 'deepali', 'deepika', 'deepti', 'devaki', 'devanshi', 'devi', 'devika', 'dhanya',
  'dhara', 'dharini', 'diksha', 'dimple', 'dipti', 'disha', 'divya', 'diya', 'dolly',
  'drishti', 'durga', 'ekta', 'elena', 'elizabeth', 'emily', 'emma', 'esha', 'eshita',
  'eva', 'farah', 'farheen', 'fatima', 'fiza', 'gargi', 'garima', 'gauri', 'gayatri',
  'geeta', 'geetanjali', 'geetika', 'gita', 'gitanjali', 'grace', 'gunjan', 'gurleen',
  'hannah', 'harini', 'harleen', 'harsha', 'harshada', 'harshita', 'heena', 'hema',
  'hemangi', 'hemlata', 'hina', 'hiral', 'indira', 'indu', 'ipsita', 'ira', 'iravati',
  'isabella', 'isha', 'ishani', 'ishika', 'ishita', 'jagruti', 'jahnavi', 'jahnvi',
  'janaki', 'janani', 'janhavi', 'janvi', 'jasleen', 'jasmeen', 'jasmine', 'jaya',
  'jayanti', 'jayashree', 'jayshree', 'jennifer', 'jessica', 'jhanvi', 'jiya', 'juhi',
  'julia', 'jyoti', 'jyotsna', 'kajal', 'kajol', 'kalpana', 'kalyani', 'kamakshi', 'kamala',
  'kamini', 'kamla', 'kamna', 'kanak', 'kanchan', 'kanika', 'kanishka', 'kanta', 'kanya',
  'kareena', 'karishma', 'karuna', 'kashish', 'kasturi', 'katherine', 'katrina', 'kaushalya',
  'kaveri', 'kavita', 'kavya', 'keerti', 'ketaki', 'khadija', 'khushboo', 'khushbu',
  'khushi', 'khyati', 'kiara', 'kimaya', 'kinjal', 'kiran', 'kirti', 'komal', 'koyal',
  'kranti', 'krisha', 'kriti', 'kritika', 'krupa', 'kruti', 'kshama', 'kumari', 'kumkum',
  'kumud', 'kusum', 'laboni', 'lajwanti', 'lakshmi', 'lalita', 'lata', 'latika', 'laura',
  'lauren', 'lavanya', 'laxmi', 'leela', 'leena', 'lekha', 'linda', 'lipika', 'lisa',
  'lopamudra', 'lucy', 'madhavi', 'madhu', 'madhubala', 'madhulika', 'madhuri', 'mahak',
  'mahima', 'maithili', 'malati', 'malavika', 'malini', 'mallika', 'mamata', 'mamta',
  'manali', 'manasi', 'mandira', 'mangala', 'manisha', 'manju', 'manjula', 'manjusha',
  'mannat', 'manorama', 'mansi', 'manya', 'maria', 'mariam', 'mary', 'maryam', 'maya',
  'mayuri', 'medha', 'meena', 'meenakshi', 'meenu', 'meera', 'megha', 'meghna', 'mehak',
  'meher', 'menaka', 'mia', 'michelle', 'mihika', 'minakshi', 'minal', 'mini', 'mira',
  'mitali', 'mithila', 'mohini', 'mona', 'monalisa', 'monica', 'monika', 'mousumi',
  'mrinalini', 'mrunal', 'mrunalini', 'mugdha', 'mukta', 'munmun', 'muskaan', 'muskan',
  'myra', 'nabanita', 'nadia', 'nagma', 'naina', 'naintara', 'nalini', 'namita', 'namrata',
  'nandani', 'nandini', 'nandita', 'nargis', 'natalie', 'navya', 'nayana', 'nayanika',
  'nazia', 'neela', 'neelam', 'neelima', 'neena', 'neeru', 'neeta', 'neeti', 'neetu',
  'neha', 'nehali', 'netra', 'nidhi', 'nigar', 'niharika', 'nikhat', 'nikita', 'nilam',
  'nilima', 'nimisha', 'nimrat', 'nina', 'nirali', 'niranjana', 'nirmala', 'nirupama',
  'nisha', 'nishita', 'nishtha', 'nita', 'niti', 'nitika', 'nitya', 'nivedita', 'niyati',
  'noor', 'nupur', 'nutan', 'ojaswi', 'olivia', 'padma', 'padmavati', 'padmini', 'palak',
  'pallavi', 'panchami', 'pankhuri', 'panna', 'pari', 'paridhi', 'parineeti', 'parinita',
  'parul', 'parvati', 'parveen', 'paulomi', 'pavani', 'pavitra', 'payal', 'payel', 'phool',
  'pinki', 'pinky', 'piya', 'pooja', 'poonam', 'poornima', 'poorva', 'prabha', 'prabhjot',
  'prachi', 'pradnya', 'pragati', 'pragya', 'prajakta', 'pramila', 'pranali', 'pranati',
  'pranita', 'prarthana', 'pratibha', 'pratiksha', 'pratima', 'pravina', 'preeti', 'prema',
  'prerna', 'prisha', 'priti', 'priya', 'priyal', 'priyam', 'priyanka', 'puja', 'punam',
  'purnima', 'purva', 'purvi', 'pushpa', 'pushpanjali', 'raashi', 'rachel', 'rachana',
  'rachna', 'radha', 'radhika', 'ragini', 'rahat', 'rajani', 'rajashree', 'rajeshwari',
  'rajkumari', 'rajni', 'rakhi', 'raksha', 'rakshita', 'rama', 'ramani', 'ramya', 'rani',
  'ranjana', 'ranjini', 'ranjita', 'rashmi', 'rashmika', 'rasika', 'rashi', 'ratna',
  'raveena', 'ravina', 'rebecca', 'reema', 'reena', 'reeta', 'reetu', 'rekha', 'renu',
  'renuka', 'resham', 'reshma', 'revati', 'rhea', 'ria', 'richa', 'riddhi', 'ridhima',
  'rima', 'rimjhim', 'rina', 'rinki', 'rinku', 'risha', 'rishika', 'rishita', 'rita',
  'ritika', 'ritu', 'rituparna', 'riya', 'rohini', 'roma', 'roopa', 'roopali', 'roshani',
  'roshni', 'rubina', 'ruby', 'rucha', 'ruchi', 'ruchika', 'ruchita', 'rukhsana', 'rukmini',
  'ruma', 'rupa', 'rupali', 'rupal', 'saanvi', 'saba', 'sabina', 'sabita', 'sadhana',
  'sadhna', 'sadia', 'safia', 'sagarika', 'saheli', 'sahiba', 'saima', 'saira', 'sajni',
  'sakshi', 'salma', 'saloni', 'samantha', 'samiksha', 'samira', 'samita', 'samreen',
  'samriddhi', 'sana', 'sanchari', 'sanchita', 'sandhya', 'sangeeta', 'sanghamitra',
  'sangita', 'sania', 'sanika', 'saniya', 'sanjana', 'sanjeevani', 'sanjukta', 'sanjula',
  'sankari', 'sanobar', 'sanskriti', 'santoshi', 'sanvi', 'sanya', 'sapana', 'sapna',
  'sara', 'sarada', 'sarah', 'sarala', 'saraswati', 'sarika', 'sarita', 'sarla', 'saroj',
  'saroja', 'sarojini', 'sasha', 'sasmita', 'satinder', 'satya', 'saumya', 'savita',
  'savitri', 'sayali', 'sayani', 'sayantani', 'seema', 'sejal', 'shabana', 'shabnam',
  'shachi', 'shagun', 'shaheen', 'shahina', 'shaila', 'shailaja', 'shailja', 'shaina',
  'shakuntala', 'shalaka', 'shalini', 'shalu', 'shama', 'shamim', 'shampa', 'shanaya',
  'shanta', 'shanti', 'sharada', 'sharanya', 'sharda', 'sharmila', 'sharmistha', 'sharvari',
  'shashi', 'shashikala', 'sheela', 'sheena', 'sheetal', 'shefali', 'shehla', 'sheila',
  'shelly', 'shibani', 'shikha', 'shilpa', 'shilpi', 'shital', 'shivangi', 'shivani',
  'shivanya', 'shobha', 'shobhana', 'shrabani', 'shraddha', 'shravani', 'shree', 'shreya',
  'shreyashi', 'shridevi', 'shristi', 'shruti', 'shubha', 'shubhangi', 'shubhi', 'shubhra',
  'shuchi', 'shukla', 'shweta', 'shyama', 'shyamali', 'sia', 'siddhi', 'sima', 'simi',
  'simran', 'sindhu', 'sita', 'sitara', 'siya', 'smita', 'smriti', 'smruti', 'sneha',
  'snehal', 'snehalata', 'snehil', 'snigdha', 'sobia', 'sofia', 'sohini', 'soma', 'sona',
  'sonakshi', 'sonal', 'sonali', 'sonalika', 'sonam', 'sonia', 'sonika', 'soniya', 'sonu',
  'sophia', 'sophie', 'soumya', 'sravani', 'sreeja', 'sreelakshmi', 'sridevi', 'srishti',
  'sruthi', 'stella', 'stephanie', 'stuti', 'subhadra', 'subhalakshmi', 'subhashini',
  'subhashree', 'subhra', 'sucheta', 'suchi', 'suchismita', 'suchitra', 'sudeshna', 'sudha',
  'sudipa', 'sudipta', 'sugandha', 'suhani', 'suhasini', 'sujata', 'sukanya', 'sukhmani',
  'sulakshana', 'sulochana', 'suman', 'sumana', 'sumati', 'sumedha', 'sumi', 'sumita',
  'sumitra', 'sunaina', 'sunanda', 'sunayana', 'sundari', 'sunidhi', 'sunita', 'sunitha',
  'suparna', 'suprabha', 'supriya', 'surabhi', 'suraksha', 'surbhi', 'surekha', 'suruchi',
  'surya', 'susan', 'sushama', 'sushila', 'sushma', 'sushmita', 'susmita', 'suvarna',
  'swagata', 'swapna', 'swapnali', 'swara', 'swarna', 'swarnali', 'swastika', 'swati',
  'sweety', 'sweta', 'tabassum', 'tahira', 'tamanna', 'tanaya', 'tanisha', 'tanishka',
  'tanmaya', 'tannu', 'tanu', 'tanuja', 'tanushree', 'tanvi', 'tanya', 'tapasi', 'tapasya',
  'tara', 'tarannum', 'tarini', 'taru', 'taruna', 'tasneem', 'tejal', 'tejasvi', 'tejaswini',
  'tina', 'tripti', 'trisha', 'trishna', 'triveni', 'trupti', 'tulika', 'tulsi', 'twinkle',
  'udita', 'ujjwala', 'uma', 'unnati', 'upasana', 'urja', 'urmila', 'urvashi', 'urvi',
  'usha', 'utpala', 'uttara', 'vaidehi', 'vaijayanti', 'vaishali', 'vaishnavi', 'vamika',
  'vandana', 'vani', 'vanika', 'vanita', 'vanshika', 'varalakshmi', 'varsha', 'vartika',
  'vasudha', 'vasundhara', 'vedika', 'veena', 'vibha', 'vibhuti', 'victoria', 'vidhi',
  'vidisha', 'vidushi', 'vidya', 'vijeta', 'vimala', 'vimla', 'vina', 'vinaya', 'vineeta',
  'vinita', 'vinodini', 'vipasha', 'visakha', 'vishakha', 'vrinda', 'vrushali', 'yamini',
  'yashasvi', 'yashaswini', 'yashika', 'yashoda', 'yashodhara', 'yasmin', 'yogini',
  'yogita', 'yukta', 'yukti', 'zahra', 'zainab', 'zara', 'zeenat', 'zoya',
]);

// Remove unisex names so ambiguous names don't get misclassified without Gender column or Kaur/Devi/Kumar cues
for (const unisex of [
  'kiran',
  'sonu',
  'satya',
  'surya',
  'shashi',
  'harsha',
  'bhanu',
  'priyam',
  'harpreet',
  'gurpreet',
  'amandeep',
  'mandeep',
  'navdeep',
  'parminder',
  'sukhwinder',
  'balwinder',
  'inderjit',
  'paramjit',
  'amarjeet',
  'prabhjot',
  'satinder',
]) {
  MALE_FIRST_NAMES.delete(unisex);
  FEMALE_FIRST_NAMES.delete(unisex);
}

function parseExplicitGenderValue(raw: string): MemberGender {
  const clean = (raw || '').trim().toLowerCase();
  if (!clean) return 'unknown';
  if (EXPLICIT_MALE_VALUES.has(clean)) return 'male';
  if (EXPLICIT_FEMALE_VALUES.has(clean)) return 'female';
  if (/\b(female|woman|women|girl|girls|lady|ladies|mahila)\b/i.test(clean)) return 'female';
  if (/\b(male|man|men|boy|boys|gents|purush)\b/i.test(clean)) return 'male';
  return 'unknown';
}

/**
 * Automatically identifies whether a customer row belongs to Men (`male`), Women/Girls (`female`),
 * or Unclassified (`unknown`) using sheet columns, name salutations, and Indian/global name analysis.
 */
export function detectMemberGender(params: {
  name: string;
  genderColumnValue?: string;
  extraFields?: Record<string, string>;
}): MemberGenderDetection {
  // 1. Direct Gender/Sex/Title column value
  if (params.genderColumnValue) {
    const parsed = parseExplicitGenderValue(params.genderColumnValue);
    if (parsed !== 'unknown') {
      return { gender: parsed, source: 'column' };
    }
  }

  // 2. Check extraFields for any gender-like column header
  if (params.extraFields) {
    for (const [header, val] of Object.entries(params.extraFields)) {
      if (GENDER_HEADER_PATTERN.test(header.trim())) {
        const parsed = parseExplicitGenderValue(val);
        if (parsed !== 'unknown') {
          return { gender: parsed, source: 'column' };
        }
      }
    }
  }

  const rawName = (params.name || '').trim();

  // 3. Name honorifics / salutations (Mr., Mrs., Ms., Miss, Shri, Smt, Kumari, etc.)
  if (FEMALE_SALUTATION_PREFIX.test(rawName)) {
    return { gender: 'female', source: 'salutation' };
  }
  if (MALE_SALUTATION_PREFIX.test(rawName)) {
    return { gender: 'male', source: 'salutation' };
  }

  // 4. Tokenized first-name + middle/surname cues
  const strippedName = rawName
    .replace(/^(?:dr\.?|prof\.?|ca\.?|adv\.?|er\.?)\s+/i, '')
    .replace(/[^a-zA-Z\s'-]/g, ' ')
    .trim();
  const tokens = strippedName
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length >= 2);

  if (tokens.length > 0) {
    // Unmistakable female middle/last tokens (e.g., Kaur, Devi, Kumari, Begum) take priority over first-name guesses
    for (let i = 1; i < tokens.length; i += 1) {
      const tok = tokens[i];
      if (FEMALE_MIDDLE_OR_LAST_TOKENS.has(tok)) {
        return { gender: 'female', source: 'name' };
      }
    }

    const first = tokens[0];
    if (FEMALE_FIRST_NAMES.has(first)) {
      return { gender: 'female', source: 'name' };
    }
    if (MALE_FIRST_NAMES.has(first)) {
      return { gender: 'male', source: 'name' };
    }

    // Fallback check for male middle tokens when first name is uncommon (e.g., Rambharose Kumar)
    for (let i = 1; i < tokens.length; i += 1) {
      const tok = tokens[i];
      if (MALE_MIDDLE_TOKENS.has(tok)) {
        return { gender: 'male', source: 'name' };
      }
    }
  }

  // 5. Fallback scan of other extra fields (e.g., Notes/Segment containing "female" or "male")
  if (params.extraFields) {
    for (const val of Object.values(params.extraFields)) {
      const text = (val || '').trim();
      if (!text) continue;
      if (/\b(female|woman|women|girl|girls|ladies|mahila)\b/i.test(text)) {
        return { gender: 'female', source: 'notes' };
      }
      if (/\b(male|man|men|boy|boys|gents|purush)\b/i.test(text)) {
        return { gender: 'male', source: 'notes' };
      }
    }
  }

  return { gender: 'unknown', source: 'unknown' };
}

/**
 * Selects callable customers for a one-click group target (`everyone`, `men`, or `women`).
 * Always skips invalid numbers, active in-progress calls, and DND-blocked rows (when enabled).
 */
export function selectCallableGroupCustomers(
  customers: SheetCustomer[],
  group: CallGroupTarget,
  options: {
    respectDndColumn: boolean;
    includePreviouslyCalled: boolean;
  }
): SheetCustomer[] {
  return customers.filter((c) => {
    if (!c.phoneValid) return false;
    if (c.status === 'Calling') return false;
    if (options.respectDndColumn && c.dndBlocked) return false;
    if (!options.includePreviouslyCalled && c.status !== 'Pending') return false;

    if (group === 'men') return c.gender === 'male';
    if (group === 'women') return c.gender === 'female';
    return true;
  });
}

export function getCallGroupLabel(group: CallGroupTarget): string {
  if (group === 'men') return 'All Men';
  if (group === 'women') return 'All Women / Girls';
  return 'Everyone';
}
