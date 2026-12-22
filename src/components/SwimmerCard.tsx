interface SwimmerCardProps {
  name: string;
  bio: string;
  accent: string;
}

export default function SwimmerCard({
  name,
  bio,
  accent,
}: SwimmerCardProps) {
  return (
    <div
      className={`bg-white rounded-2xl shadow-lg overflow-hidden border-t-4 hover:shadow-xl transition-shadow ${accent}`}
    >
      {/* Photo placeholder */}
      <div className="bg-gradient-to-br from-green-100 to-cyan-100 h-56 flex items-center justify-center">
        <div className="w-28 h-28 rounded-full bg-gradient-to-br from-green-300 to-cyan-300 flex items-center justify-center text-5xl shadow-inner">
          🏊‍♀️
        </div>
      </div>
      <div className="p-6">
        <h3 className="text-2xl font-bold text-gray-900 mb-3">{name}</h3>
        <p className="text-gray-600 leading-relaxed">{bio}</p>
      </div>
    </div>
  );
}
